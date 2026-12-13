-- Migração corretiva para garantir que `home_cards_config` na tabela `profiles`
-- tenha sempre um valor JSONB padrão válido e não falhe em constraints NOT NULL.

ALTER TABLE public.profiles
  ALTER COLUMN home_cards_config
  SET DEFAULT '[
    {"key":"accounts","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"credit_cards","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"monthly_balance","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"expenses_by_category","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"planning","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"goals","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"recent_transactions","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"pending_bills","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"credit_limit_overview","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"daily_average","visible":true,"mode":"expanded","viewMode":"detailed"},
    {"key":"spending_goal","visible":true,"mode":"expanded","viewMode":"detailed"}
  ]'::jsonb;

UPDATE public.profiles
SET home_cards_config = '[
  {"key":"accounts","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"credit_cards","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"monthly_balance","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"expenses_by_category","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"planning","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"goals","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"recent_transactions","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"pending_bills","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"credit_limit_overview","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"daily_average","visible":true,"mode":"expanded","viewMode":"detailed"},
  {"key":"spending_goal","visible":true,"mode":"expanded","viewMode":"detailed"}
]'::jsonb
WHERE home_cards_config IS NULL;
