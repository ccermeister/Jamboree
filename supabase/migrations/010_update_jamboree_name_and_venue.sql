UPDATE public.jamboree_settings
SET jamboree_name = '2026 Council-wide Scouts Jamboree',
    venue = 'BSP Campsite, Brgy. Alubijid, Buenavista, Agusan del Norte',
    start_date = DATE '2026-12-19',
    end_date = DATE '2026-12-23',
    updated_at = NOW()
WHERE id = 1;
