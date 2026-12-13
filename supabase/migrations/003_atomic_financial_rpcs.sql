-- =============================================================================
-- 003_atomic_financial_rpcs.sql
-- RPCs atômicas (uma única transação SQL por chamada) para as operações
-- financeiras compostas do MobFinance. IDEMPOTENTE (create or replace).
--
-- Pré-requisito: tabelas/colunas/RLS do supabase_fixes.sql já aplicados.
--
-- Todas as funções públicas são SECURITY DEFINER, exigem auth.uid() e filtram
-- TODAS as consultas por user_id = auth.uid() (SECURITY DEFINER ignora RLS, então
-- a verificação de dono é feita manualmente em cada acesso).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers internos (NÃO expostos ao cliente)
-- -----------------------------------------------------------------------------

create or replace function public._mf_require_uid()
returns uuid
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado' using errcode = '28000';
  end if;
  return v_uid;
end;
$$;

-- Trava (FOR UPDATE) as contas em ordem de id: evita deadlock entre transferências opostas.
create or replace function public._mf_lock_accounts(p_uid uuid, p_accounts uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1
    from public.accounts a
   where a.user_id = p_uid
     and a.id = any (p_accounts)
   order by a.id
     for update;
end;
$$;

-- Soma p_delta ao saldo de uma conta do usuário.
create or replace function public._mf_bump_balance(p_uid uuid, p_account uuid, p_delta numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_delta = 0 then
    return;
  end if;

  update public.accounts
     set current_balance = current_balance + p_delta,
         updated_at = now()
   where id = p_account
     and user_id = p_uid;

  if not found then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;
end;
$$;

-- Aplica (p_dir = 1) ou reverte (p_dir = -1) o efeito de um lançamento nos saldos.
create or replace function public._mf_apply_balance(
  p_uid uuid,
  p_type text,
  p_amount numeric,
  p_account uuid,
  p_dest uuid,
  p_dir integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v numeric := coalesce(p_amount, 0) * p_dir;
begin
  if p_type = 'income' then
    perform public._mf_bump_balance(p_uid, p_account, v);
  elsif p_type = 'expense' then
    perform public._mf_bump_balance(p_uid, p_account, -v);
  elsif p_type = 'transfer' then
    perform public._mf_bump_balance(p_uid, p_account, -v);
    if p_dest is not null then
      perform public._mf_bump_balance(p_uid, p_dest, v);
    end if;
  else
    raise exception 'Tipo de lançamento inválido: %', p_type;
  end if;
end;
$$;

-- Garante que conta/destino/categoria informados pertencem ao usuário.
create or replace function public._mf_check_refs(
  p_uid uuid,
  p_account uuid,
  p_dest uuid,
  p_category uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_account is null
     or not exists (select 1 from public.accounts where id = p_account and user_id = p_uid) then
    raise exception 'Conta inválida' using errcode = 'P0002';
  end if;

  if p_dest is not null
     and not exists (select 1 from public.accounts where id = p_dest and user_id = p_uid) then
    raise exception 'Conta de destino inválida' using errcode = 'P0002';
  end if;

  if p_category is not null
     and not exists (select 1 from public.categories where id = p_category and user_id = p_uid) then
    raise exception 'Categoria inválida' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public._mf_require_uid() from public, anon, authenticated;
revoke all on function public._mf_lock_accounts(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public._mf_bump_balance(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public._mf_apply_balance(uuid, text, numeric, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public._mf_check_refs(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1) Criar lançamentos (único, recorrente ou parcelado) + saldos
-- -----------------------------------------------------------------------------

create or replace function public.create_transactions_atomic(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_accounts uuid[];
  r public.transactions%rowtype;
  v_count integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Payload de lançamentos inválido';
  end if;

  select coalesce(array_agg(distinct x), '{}')
    into v_accounts
    from (
      select (e ->> 'account_id')::uuid as x from jsonb_array_elements(p_rows) e
      union
      select (e ->> 'destination_account_id')::uuid from jsonb_array_elements(p_rows) e
    ) s
   where x is not null;

  perform public._mf_lock_accounts(v_uid, v_accounts);

  for r in select * from jsonb_populate_recordset(null::public.transactions, p_rows) loop
    if r.type not in ('income', 'expense', 'transfer') then
      raise exception 'Tipo de lançamento inválido: %', r.type;
    end if;
    if r.amount is null or r.amount < 0 then
      raise exception 'Valor inválido';
    end if;

    perform public._mf_check_refs(v_uid, r.account_id, r.destination_account_id, r.category_id);

    insert into public.transactions (
      id, user_id, account_id, destination_account_id, category_id, type, amount,
      description, notes, transaction_date, is_paid, is_fixed, recurrence_type,
      installment_group_id, installment_number, installment_total, created_at, updated_at
    ) values (
      coalesce(r.id, gen_random_uuid()), v_uid, r.account_id,
      case when r.type = 'transfer' then r.destination_account_id else null end,
      case when r.type = 'transfer' then null else r.category_id end,
      r.type, r.amount, coalesce(r.description, ''), r.notes, r.transaction_date,
      coalesce(r.is_paid, false), coalesce(r.is_fixed, false),
      coalesce(r.recurrence_type, 'none'),
      r.installment_group_id, r.installment_number, r.installment_total,
      coalesce(r.created_at, now()), coalesce(r.updated_at, now())
    );

    if coalesce(r.is_paid, false) then
      perform public._mf_apply_balance(
        v_uid, r.type, r.amount, r.account_id,
        case when r.type = 'transfer' then r.destination_account_id else null end, 1
      );
    end if;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2) Atualizar lançamento: reverte o efeito antigo, grava e aplica o novo
-- -----------------------------------------------------------------------------

create or replace function public.update_transaction_atomic(
  p_id uuid,
  p_account_id uuid,
  p_destination_account_id uuid,
  p_category_id uuid,
  p_type text,
  p_amount numeric,
  p_description text,
  p_notes text,
  p_transaction_date date,
  p_is_paid boolean,
  p_is_fixed boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_old public.transactions%rowtype;
  v_dest uuid := case when p_type = 'transfer' then p_destination_account_id else null end;
  v_cat uuid := case when p_type = 'transfer' then null else p_category_id end;
begin
  if p_type not in ('income', 'expense', 'transfer') then
    raise exception 'Tipo de lançamento inválido: %', p_type;
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'Valor inválido';
  end if;

  select * into v_old
    from public.transactions
   where id = p_id and user_id = v_uid
     for update;

  if not found then
    raise exception 'Lançamento não encontrado' using errcode = 'P0002';
  end if;

  perform public._mf_lock_accounts(
    v_uid,
    array_remove(array[v_old.account_id, v_old.destination_account_id, p_account_id, v_dest], null)
  );
  perform public._mf_check_refs(v_uid, p_account_id, v_dest, v_cat);

  if v_old.is_paid then
    perform public._mf_apply_balance(
      v_uid, v_old.type, v_old.amount, v_old.account_id, v_old.destination_account_id, -1
    );
  end if;

  update public.transactions
     set account_id = p_account_id,
         destination_account_id = v_dest,
         category_id = v_cat,
         type = p_type,
         amount = p_amount,
         description = coalesce(p_description, ''),
         notes = p_notes,
         transaction_date = p_transaction_date,
         is_paid = coalesce(p_is_paid, false),
         is_fixed = coalesce(p_is_fixed, false),
         updated_at = now()
   where id = p_id and user_id = v_uid;

  if coalesce(p_is_paid, false) then
    perform public._mf_apply_balance(v_uid, p_type, p_amount, p_account_id, v_dest, 1);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3) Excluir lançamento (idempotente) revertendo o saldo
-- -----------------------------------------------------------------------------

create or replace function public.delete_transaction_atomic(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_old public.transactions%rowtype;
begin
  select * into v_old
    from public.transactions
   where id = p_id and user_id = v_uid
     for update;

  if not found then
    return;
  end if;

  perform public._mf_lock_accounts(
    v_uid, array_remove(array[v_old.account_id, v_old.destination_account_id], null)
  );

  if v_old.is_paid then
    perform public._mf_apply_balance(
      v_uid, v_old.type, v_old.amount, v_old.account_id, v_old.destination_account_id, -1
    );
  end if;

  delete from public.transactions where id = p_id and user_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4) Alternar efetivado/previsto
-- -----------------------------------------------------------------------------

create or replace function public.toggle_transaction_paid_atomic(p_id uuid, p_is_paid boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_old public.transactions%rowtype;
begin
  select * into v_old
    from public.transactions
   where id = p_id and user_id = v_uid
     for update;

  if not found then
    raise exception 'Lançamento não encontrado' using errcode = 'P0002';
  end if;

  if coalesce(v_old.is_paid, false) = coalesce(p_is_paid, false) then
    return;
  end if;

  perform public._mf_lock_accounts(
    v_uid, array_remove(array[v_old.account_id, v_old.destination_account_id], null)
  );

  perform public._mf_apply_balance(
    v_uid, v_old.type, v_old.amount, v_old.account_id, v_old.destination_account_id,
    case when p_is_paid then 1 else -1 end
  );

  update public.transactions
     set is_paid = p_is_paid, updated_at = now()
   where id = p_id and user_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5) Ajuste de saldo: lê o saldo no servidor (FOR UPDATE), calcula a diferença,
--    insere a transação de ajuste e grava o novo saldo
-- -----------------------------------------------------------------------------

create or replace function public.set_account_balance_atomic(
  p_account_id uuid,
  p_new_balance numeric,
  p_description text default null,
  p_date date default null
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_current numeric;
  v_diff numeric;
begin
  if p_new_balance is null then
    raise exception 'Saldo inválido';
  end if;

  select current_balance into v_current
    from public.accounts
   where id = p_account_id and user_id = v_uid
     for update;

  if not found then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;

  v_diff := p_new_balance - coalesce(v_current, 0);

  if abs(v_diff) < 0.0001 then
    return v_current;
  end if;

  insert into public.transactions (
    id, user_id, account_id, destination_account_id, category_id, type, amount,
    description, notes, transaction_date, is_paid, is_fixed, recurrence_type,
    installment_group_id, installment_number, installment_total, created_at, updated_at
  ) values (
    gen_random_uuid(), v_uid, p_account_id, null, null,
    case when v_diff >= 0 then 'income' else 'expense' end,
    abs(v_diff), coalesce(nullif(btrim(p_description), ''), 'Ajuste de saldo'),
    'Ajuste manual de saldo da conta',
    coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date),
    true, false, 'none', null, null, null, now(), now()
  );

  update public.accounts
     set current_balance = p_new_balance, updated_at = now()
   where id = p_account_id and user_id = v_uid;

  return p_new_balance;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6) Metas: ajusta goals.current_amount (FOR UPDATE) e, se houver conta,
--    registra a movimentação (depósito = despesa, resgate = receita)
-- -----------------------------------------------------------------------------

create or replace function public.adjust_goal_amount_atomic(
  p_goal_id uuid,
  p_delta numeric,
  p_account_id uuid default null,
  p_date date default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_goal public.goals%rowtype;
  v_next numeric;
  v_applied numeric;
  v_status text;
  v_type text;
begin
  if p_delta is null then
    raise exception 'Valor inválido';
  end if;

  select * into v_goal
    from public.goals
   where id = p_goal_id and user_id = v_uid
     for update;

  if not found then
    raise exception 'Meta não encontrada' using errcode = 'P0002';
  end if;

  v_next := greatest(0, coalesce(v_goal.current_amount, 0) + p_delta);
  v_applied := v_next - coalesce(v_goal.current_amount, 0);   -- respeita o piso em zero
  v_status := case
    when coalesce(v_goal.target_amount, 0) > 0 and v_next >= v_goal.target_amount then 'completed'
    when v_goal.status = 'completed' then 'active'
    else v_goal.status
  end;

  update public.goals
     set current_amount = v_next, status = v_status, updated_at = now()
   where id = p_goal_id and user_id = v_uid;

  if p_account_id is not null and abs(v_applied) > 0 then
    perform public._mf_lock_accounts(v_uid, array[p_account_id]);
    perform public._mf_check_refs(v_uid, p_account_id, null, null);

    v_type := case when v_applied > 0 then 'expense' else 'income' end;

    insert into public.transactions (
      id, user_id, account_id, destination_account_id, category_id, type, amount,
      description, notes, transaction_date, is_paid, is_fixed, recurrence_type,
      installment_group_id, installment_number, installment_total, created_at, updated_at
    ) values (
      gen_random_uuid(), v_uid, p_account_id, null, null, v_type, abs(v_applied),
      case when v_applied > 0 then 'Depósito na meta: ' else 'Resgate da meta: ' end || v_goal.name,
      'Meta #' || p_goal_id::text,
      coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date),
      true, false, 'none', null, null, null, now(), now()
    );

    perform public._mf_apply_balance(v_uid, v_type, abs(v_applied), p_account_id, null, 1);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7) Pagamento de fatura: despesa na conta + atualização da fatura
-- -----------------------------------------------------------------------------

create or replace function public.pay_credit_card_invoice_atomic(
  p_invoice_id uuid,
  p_account_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_category_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
  v_inv public.credit_card_invoices%rowtype;
  v_card_name text;
  v_pay numeric := greatest(0, coalesce(p_amount, 0));
  v_next numeric;
  v_full boolean;
begin
  select * into v_inv
    from public.credit_card_invoices
   where id = p_invoice_id and user_id = v_uid
     for update;

  if not found then
    raise exception 'Fatura não encontrada' using errcode = 'P0002';
  end if;

  select name into v_card_name
    from public.credit_cards
   where id = v_inv.credit_card_id and user_id = v_uid;

  v_next := coalesce(v_inv.paid_amount, 0) + v_pay;
  v_full := v_next >= coalesce(v_inv.total_amount, 0) and coalesce(v_inv.total_amount, 0) > 0;

  if v_pay > 0 then
    perform public._mf_lock_accounts(v_uid, array[p_account_id]);
    perform public._mf_check_refs(v_uid, p_account_id, null, p_category_id);

    insert into public.transactions (
      id, user_id, account_id, destination_account_id, category_id, type, amount,
      description, notes, transaction_date, is_paid, is_fixed, recurrence_type,
      installment_group_id, installment_number, installment_total, created_at, updated_at
    ) values (
      gen_random_uuid(), v_uid, p_account_id, null, p_category_id, 'expense', v_pay,
      'Pagamento fatura ' || coalesce(v_card_name, 'Cartão') || ' (' ||
        to_char(v_inv.reference_month, 'YYYY-MM') || ')',
      'Fatura #' || v_inv.id::text,
      coalesce(p_payment_date, (now() at time zone 'America/Sao_Paulo')::date),
      true, false, 'none', null, null, null, now(), now()
    );

    perform public._mf_apply_balance(v_uid, 'expense', v_pay, p_account_id, null, 1);
  end if;

  update public.credit_card_invoices
     set paid_amount = round(v_next, 2),
         status = case when v_full then 'paid' else status end,
         paid_at = case when v_full then now() else paid_at end,
         updated_at = now()
   where id = p_invoice_id and user_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8) Contagem de lançamentos por conta (agregada no servidor: sem limite de 1.000 linhas)
-- -----------------------------------------------------------------------------

create or replace function public.get_account_transaction_counts()
returns table (account_id uuid, total bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
begin
  return query
  select s.acc, count(*)::bigint
    from (
      select t.account_id as acc
        from public.transactions t
       where t.user_id = v_uid and t.account_id is not null
      union all
      select t.destination_account_id
        from public.transactions t
       where t.user_id = v_uid
         and t.destination_account_id is not null
         and t.destination_account_id <> t.account_id
    ) s
   group by s.acc;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9) Exclusão da própria conta: apaga public.* + profiles + auth.users (1 transação)
-- -----------------------------------------------------------------------------

create or replace function public.delete_own_user()
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := public._mf_require_uid();
begin
  delete from public.credit_card_transactions where user_id = v_uid;
  delete from public.credit_card_invoices where user_id = v_uid;
  delete from public.transactions where user_id = v_uid;
  delete from public.monthly_budgets where user_id = v_uid;
  delete from public.goals where user_id = v_uid;
  delete from public.credit_cards where user_id = v_uid;
  delete from public.tags where user_id = v_uid;
  delete from public.categories where user_id = v_uid;
  delete from public.accounts where user_id = v_uid;
  delete from public.profiles where id = v_uid;
  delete from auth.users where id = v_uid;
end;
$$;

-- delete_user() (versão anterior) passa a ser apenas um atalho
create or replace function public.delete_user()
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  perform public.delete_own_user();
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões: somente usuários autenticados executam as RPCs públicas
-- -----------------------------------------------------------------------------

revoke all on function public.create_transactions_atomic(jsonb) from public, anon;
revoke all on function public.update_transaction_atomic(uuid, uuid, uuid, uuid, text, numeric, text, text, date, boolean, boolean) from public, anon;
revoke all on function public.delete_transaction_atomic(uuid) from public, anon;
revoke all on function public.toggle_transaction_paid_atomic(uuid, boolean) from public, anon;
revoke all on function public.set_account_balance_atomic(uuid, numeric, text, date) from public, anon;
revoke all on function public.adjust_goal_amount_atomic(uuid, numeric, uuid, date) from public, anon;
revoke all on function public.pay_credit_card_invoice_atomic(uuid, uuid, numeric, date, uuid) from public, anon;
revoke all on function public.get_account_transaction_counts() from public, anon;
revoke all on function public.delete_own_user() from public, anon;
revoke all on function public.delete_user() from public, anon;

grant execute on function public.create_transactions_atomic(jsonb) to authenticated;
grant execute on function public.update_transaction_atomic(uuid, uuid, uuid, uuid, text, numeric, text, text, date, boolean, boolean) to authenticated;
grant execute on function public.delete_transaction_atomic(uuid) to authenticated;
grant execute on function public.toggle_transaction_paid_atomic(uuid, boolean) to authenticated;
grant execute on function public.set_account_balance_atomic(uuid, numeric, text, date) to authenticated;
grant execute on function public.adjust_goal_amount_atomic(uuid, numeric, uuid, date) to authenticated;
grant execute on function public.pay_credit_card_invoice_atomic(uuid, uuid, numeric, date, uuid) to authenticated;
grant execute on function public.get_account_transaction_counts() to authenticated;
grant execute on function public.delete_own_user() to authenticated;
grant execute on function public.delete_user() to authenticated;
