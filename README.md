# MobFinance

Aplicativo mobile nativo (Android) de gestão financeira pessoal construído com arquitetura **Offline-First**, controle integral dos dados pelo usuário e sincronização automática em nuvem.

Projetado para oferecer uma experiência fluida, ergonomia para uso com uma mão, identidade visual roxa/índigo (`#5E35B1` / `#7E57C2`) com alternância automática entre **Light Mode** e **Dark Mode**, portabilidade total de backups e entregas contínuas via **OTA (Over-The-Air)** sem necessidade de gerar novos APKs a cada atualização.

---

## Visão Geral

O **MobFinance** centraliza o controle de contas bancárias, cartões de crédito, faturas, planejamento mensal, objetivos financeiros e relatórios analíticos diretamente no smartphone, operando com 100% de responsividade mesmo em **Modo Avião** ou sem conexão com a internet.

### Principais Diferenciais

- **Operação Offline-First real:** leitura e escrita instantâneas em banco relacional local (`Expo SQLite`) com sincronização em segundo plano para o `Supabase` assim que a rede estiver disponível.
- **Modelagem contábil consistente:** compras no cartão de crédito compõem faturas (despesas previstas) e só afetam o saldo da conta bancária no momento do pagamento da fatura, enquanto transferências entre contas não distorcem receitas ou despesas.
- **Privacidade e segurança:** sessão única persistente criptografada (`Expo SecureStore`), isolamento multi-usuário por **Row Level Security (RLS)** no PostgreSQL e bloqueio opcional na abertura por biometria, PIN ou senha nativa do Android (`Expo LocalAuthentication`).
- **Independência de dados:** importador histórico de CSV do Mobills e mecanismo nativo de **Backup Completo Portável** para migração entre dispositivos.

---

## Arquitetura Offline-First & Stack Tecnológica

| Camada | Tecnologia | Papel na Arquitetura |
| :--- | :--- | :--- |
| **Framework Mobile** | React Native + Expo SDK + TypeScript | Aplicação mobile nativa com renderização fluida e tipagem estrita. |
| **Interface & Animações** | NativeWind (Tailwind CSS) + React Native Reanimated + Lucide Icons | Estilização responsiva com tokens Light/Dark automáticos e micro-interações. |
| **Banco Local** | Expo SQLite + Drizzle ORM | Persistência relacional local de baixa latência para funcionamento pleno offline. |
| **Nuvem & Auth** | Supabase (PostgreSQL + Auth + RLS) | Autenticação persistente, backup em nuvem e isolamento por `user_id`. |
| **Segurança Local** | Expo SecureStore + Expo LocalAuthentication | Armazenamento criptografado de tokens e desbloqueio biométrico/PIN do dispositivo. |
| **Build & Entrega Contínua** | Expo EAS Build + EAS Update + GitHub Actions | Geração do APK em nuvem e atualizações OTA automáticas via `git push`. |

### Fluxo de Sincronização (`SQLite <-> Supabase`)

1. **Escrita local imediata:** toda criação, edição ou exclusão é gravada primeiramente no SQLite do dispositivo com UUID v4 gerado no cliente e marcação `sync_status = 'pending'`.
2. **Fila de sincronização (`sync_queue`):** operações realizadas sem conexão são enfileiradas localmente sem bloquear o uso do aplicativo.
3. **Detecção de rede e reconciliação:** ao detectar conectividade (`NetInfo`), o **Sync Engine** envia alterações pendentes em lote para o Supabase e aplica atualizações remotas usando controle por `updated_at`.

---

## Funcionalidades Principais

### Contas com Conta Padrão
- Cadastro de contas correntes, carteiras/dinheiro físico, poupança e investimentos, com presets visuais de bancos ou personalização completa.
- Definição de exatamente **1 Conta Padrão** pré-selecionada automaticamente ao abrir o formulário de nova Receita ou Despesa.
- Suporte a reajuste manual de saldo, arquivamento de contas e **transferências entre contas** sem contabilizá-las nos gráficos de receitas ou despesas.

### Cartões de Crédito e Faturas Abertas/Fechadas
- Gestão de cartões com limite total, bandeira, dia de fechamento, dia de vencimento e conta padrão de pagamento.
- Cálculo automático da fatura alvo conforme a data da compra em relação ao dia de fechamento, além de parcelamento em **Nx** com alocação automática de centavos de arredondamento na 1ª parcela.
- Painel consolidado dividido em abas **Faturas abertas** e **Faturas fechadas**, com acompanhamento de limite usado e disponível.
- Operações avançadas na fatura: pagamento total ou adiantado (parcial), mover compra entre faturas, lançar estorno/crédito, ajuste manual, despesas fixas no cartão, lista de ignoradas e histórico de faturas pagas.

### Planejamento Mensal Inteligente
- Metas mensais por categoria e teto global com visão consolidada (**Planejamento total**, **Restam**, **Disponível por dia** e **Disponível por semana**) utilizando barra dupla (**Despesas Pagas** vs. **Despesas Previstas**).
- Exibição automática do total gasto no mês anterior logo abaixo de cada categoria no momento da seleção de metas.
- Alternância entre **Regime de Competência** (data da compra no cartão) e **Regime de Caixa** (data de vencimento da fatura).
- Botão **Repetir planejamento do mês anterior** e indicadores comparativos de desempenho.

### Importador CSV Mobills e Backup Completo Portável
- **Importador CSV Mobills:** leitura de relatórios em `UTF-16LE` ou `UTF-8` delimitados por `;`, criando automaticamente contas e categorias ausentes e preservando o saldo histórico sem gerar duplicidades.
- **Backup Completo Portável:** exportação e restauração integral de todo o ecossistema do usuário (preferências de UI, contas, cartões, faturas abertas/fechadas/pagas, compras futuras, categorias, tags, recorrências, planejamentos, objetivos e transações) em pacote versionado (`schema_version`) com reconstrução de vínculos por UUID.

### Dashboard, Transações e Análises
- **Dashboard modular:** resumo mensal com botão de privacidade (ocultar valores) e cards reordenáveis (Contas, Cartões, Despesas por categoria, Planejamento, Economia, Frequência de gastos, Balanço, Objetivos e Favoritos).
- **Extrato e Lançamentos:** busca textual, filtros combinados, lançamentos fixos/recorrentes (editar ocorrência atual, futuras ou todas), transações favoritas para relançamento rápido e opção de ignorar transações nos relatórios.
- **Análises complementares:** gráficos por categoria, Meu Desempenho, Balanço Mensal, Calendário Financeiro, Objetivos, Tags e Calculadoras financeiras.

---

## Estrutura de Pastas Planejada

```text
MobFinance/
├── .github/
│   └── workflows/              # Esteira CI/CD e atualizações OTA (EAS Update)
├── documentação/               # Especificação de engenharia (SRS/PRD v2.0) e insumos de migração
├── supabase/
│   └── migrations/             # Scripts SQL do schema completo e políticas RLS
├── src/
│   ├── app/                    # Rotas e telas (Expo Router: auth, tabs, modais)
│   ├── components/             # Componentes reutilizáveis, cards modulares e formulários
│   ├── db/                     # Schema Drizzle ORM (SQLite), conexão e migrations locais
│   ├── services/
│   │   ├── sync/               # Motor Offline-First (sync_queue, NetInfo, reconciliação)
│   │   ├── import/             # Parser CSV do Mobills (UTF-16LE / UTF-8)
│   │   ├── backup/             # Exportação e restauração do Backup Completo Portável
│   │   └── auth/               # Integração Supabase Auth, SecureStore e Biometria
│   ├── store/                  # Estado global e preferências de UI
│   ├── theme/                  # Tokens de cores Light/Dark e tipografia
│   ├── types/                  # Tipagens TypeScript compartilhadas
│   └── utils/                  # Cálculos contábeis, datas de fatura e formatação monetária
├── .gitignore
├── app.json / app.config.ts    # Configuração Expo + EAS
├── package.json
└── README.md
```

---

## Roadmap de Desenvolvimento (6 Fases)

- [x] **Fase 1 — Repositório GitHub & Infraestrutura Supabase:** Estrutura inicial do repositório, documentação, versionamento Git e criação do script SQL completo (10 tabelas + políticas RLS) em `supabase/migrations/`.
- [ ] **Fase 2 — Setup do Projeto Mobile, Tema & Offline Engine:** Inicialização do projeto Expo + TypeScript, tema roxo/índigo (Light/Dark automático), `SecureStore` + Biometria, `Expo SQLite` + `Drizzle ORM` e motor de sincronização automática (`sync_queue`).
- [ ] **Fase 3 — Migração Mobills CSV & Backup Completo:** Implementação do importador CSV (`UTF-16LE`/`UTF-8`) para histórico financeiro e do motor de exportação/restauração do Backup Completo Portável.
- [ ] **Fase 4 — Telas Core (Dashboard, Contas, Extrato e Lançamentos):** Navegação principal, gestão de contas com Conta Padrão, lançamentos recorrentes/transferências, filtros e customização de cards na tela inicial.
- [ ] **Fase 5 — Módulo de Cartões de Crédito & Planejamento Mensal:** Gestão completa de faturas abertas/fechadas (parcelamento, mover compra, adiantamento, estorno, ajuste) e planejamento mensal inteligente com comparativo do mês anterior.
- [ ] **Fase 6 — Build Inicial APK & Esteira OTA:** Geração do APK via Expo EAS Build e ativação do workflow no GitHub Actions para publicação contínua de atualizações via `git push`.

---

## Documentação de Referência

- Especificação completa de requisitos, regras de negócio (RN-01 a RN-10), requisitos funcionais/não funcionais e modelagem relacional disponível na pasta [`documentação/`](./documentação/).
