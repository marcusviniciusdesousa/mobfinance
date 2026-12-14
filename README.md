# MobFinance

Aplicativo mobile nativo (Android) de gestão financeira pessoal desenvolvido com **React Native**, **Expo**, **TypeScript** e **Supabase**. Projetado para oferecer controle total sobre finanças pessoais, cartões de crédito, planejamento mensal e metas semanais/diárias com interface moderna em Light Mode e Dark Mode.

> **Status do Projeto:** `v3.0 — Release Candidate` (Core funcional completo, pronto para auditoria estática e geração de `.apk` via Expo EAS Build).

---

## Funcionalidades Implementadas

### 1. Lançamentos & Calculadora Estilo Mobills
* **Modal Unificado (`TransactionModal`):** Criação e edição de **Despesas**, **Receitas**, **Despesas no Cartão** e **Transferências entre contas**.
* **Identidade Cromática Contextual:** O cabeçalho, controles ativos e a calculadora adaptam automaticamente sua cor de destaque conforme o tipo de lançamento:
  * **Despesa:** `#D4605E` (Vermelho Coral)
  * **Receita:** `#2E9E5B` (Verde Esmeralda)
  * **Despesa no Cartão:** `#149E8E` (Verde-água / Teal)
  * **Transferência:** `#7A6FB0` (Roxo / Índigo)
* **Calculadora Customizada (`CustomCalculatorKeyboard`):** Visor superior em `R$` com formatação brasileira em tempo real, suporte a expressões aritméticas (`÷`, `×`, `-`, `+`, `=`), backspace rápido (segurar limpa para `0`) e botões `CANCELAR` / `CONCLUÍDO` sincronizados com a cor da operação.
* **Automação & Recorrência:** Sugestão automática da categoria mais utilizada no mês, repetição mensal/semanal/parcelada (2x a 24x) e status Pago/Recebido vs. Pendente.

### 2. Planejamento Mensal & Meta Semanal / Diária
* **Orçamentos por Categoria:** Limites mensais por categoria com barra de progresso dupla (**Despesas Pagas** vs. **Despesas Previstas**), cálculo de saldo restante e média diária disponível.
* **Wizard de Criação em 4 Etapas:** Assistente guiado para definir orçamento global, selecionar categorias, distribuir limites e revisar o planejamento mensal (com opção de repetir meses anteriores).
* **Meta de Controle de Gastos (`planningSpendingGoal.ts`):**
  * Divisão real por semanas do calendário (**Dom–Sáb**) ou metas diárias.
  * Badges de status por semana (**Encerrada**, **Atual**, **Futura**).
  * Fluxo visual **De → Para** exibindo o valor base riscado, o limite vigente ajustado e o badge de variação (`+sobra` / `-excesso`), com escolha entre repassar a diferença para a próxima semana ou diluir nas semanas restantes.
* **Critério de Cartão Configurável:** Alternância entre contabilizar compras no cartão pela **data da compra** ou pela **data da fatura**.

### 3. Cartões de Crédito & Faturas
* Painel consolidado de **Faturas Abertas** e **Faturas Fechadas** com barra de limite utilizado e disponível.
* Fechamento automático de ciclo por dia de corte e vencimento.
* Parcelamento de compras (`1x` a `24x`) com validação de limite disponível e exclusão granular (somente a parcela atual ou todas as parcelas).
* Pagamento total ou parcial de faturas, estornos, ajustes manuais e histórico de faturas pagas.

### 4. Contas, Extrato, Objetivos e Portabilidade
* **Contas (`accounts.tsx`):** Cadastro de contas correntes, carteiras, poupança e investimentos com identidade visual bancária (`BankBadge`), reajuste manual de saldo e definição de conta padrão.
* **Extrato (`transactions.tsx`):** Listagem agrupada por dia com busca textual, filtros por tipo/conta/categoria e ações rápidas.
* **Objetivos (`goals.tsx`):** Acompanhamento de reservas financeiras e metas de economia.
* **Migração & Dados:** Importação de histórico via CSV do Mobills (`UTF-16LE` / `UTF-8`), exportação/importação de dados e suporte a tema Claro/Escuro (`useAppTheme`).

---

## Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **Framework & Linguagem** | React Native, Expo SDK, Expo Router, TypeScript |
| **Estilização & UI** | NativeWind (Tailwind CSS), `useAppTheme`, Lucide Icons |
| **Animações & Feedback** | React Native Reanimated, Expo Haptics, `FeedbackProvider` (Toasts & Confirmações) |
| **Backend & Banco de Dados** | Supabase (PostgreSQL, Auth, Row Level Security) |
| **Build & Distribuição** | Expo EAS Build (`eas.json` — perfil `preview` gerando `.apk`) |

---

## Estrutura do Projeto

```text
src/
├── app/
│   └── (app)/
│       ├── (tabs)/
│       │   └── transactions.tsx      # Extrato consolidado
│       ├── accounts.tsx              # Contas bancárias e carteiras
│       ├── cards.tsx                 # Cartões de crédito e faturas
│       ├── categories.tsx            # Categorias personalizadas
│       ├── goals.tsx                 # Objetivos financeiros
│       ├── planning.tsx              # Planejamento mensal e meta semanal
│       ├── profile.tsx               # Perfil do usuário
│       └── settings.tsx              # Preferências, tema e importação/exportação
├── components/
│   ├── accounts/
│   │   ├── BankBadge.tsx             # Ícones e cores de bancos
│   │   └── CreateAccountModal.tsx    # Modal de criação de conta
│   ├── common/
│   │   ├── CustomCalculatorKeyboard.tsx  # Calculadora estilo Mobills
│   │   └── FeedbackProvider.tsx      # Sistema global de Toasts e confirmações
│   └── transactions/
│       └── TransactionModal.tsx      # Modal unificado de lançamentos
├── services/
│   ├── dataRefresh.ts                # Barramento reativo de atualização entre telas
│   └── supabaseRepository.ts         # Repositório paginado e mutações no Supabase
├── theme/
│   └── ThemeProvider.tsx             # Tokens de tema Light / Dark
├── types/
│   └── database.ts                   # Tipagens das tabelas do Supabase
└── utils/
    ├── budgetProgress.ts             # Cálculos de progresso do orçamento
    ├── currencyExpression.ts         # Avaliador seguro da calculadora
    ├── currencyMask.ts               # Formatação monetária BRL (R$)
    └── planningSpendingGoal.ts       # Motor de metas semanais e repasses