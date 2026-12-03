-- Migração corretiva para garantir que `home_cards_config` na tabela `profiles`
-- tenha sempre um valor JSONB padrão válido e não falhe em constraints NOT NULL.

ALTER TABLE public.profiles
  ALTER COLUMN home_cards_config
  SET DEFAULT '[
    {"id":"balance_summary","visible":true,"order":0},
    {"id":"accounts_list","visible":true,"order":1},
    {"id":"monthly_flow","visible":true,"order":2},
    {"id":"recent_transactions","visible":true,"order":3}
  ]'::jsonb;

UPDATE public.profiles
SET home_cards_config = '[
  {"id":"balance_summary","visible":true,"order":0},
  {"id":"accounts_list","visible":true,"order":1},
  {"id":"monthly_flow","visible":true,"order":2},
  {"id":"recent_transactions","visible":true,"order":3}
]'::jsonb
WHERE home_cards_config IS NULL;
