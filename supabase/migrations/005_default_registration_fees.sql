UPDATE public.fee_rates
SET amount = 500,
    updated_at = NOW()
WHERE category IN (
  'Kid Scouts',
  'Kab Scouts',
  'Boy Scouts',
  'Senior Scouts',
  'Rover Scouts',
  'Unit Leader'
);
