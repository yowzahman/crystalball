-- Point Q3 (USD/COP Year-End Exchange Rate) directly to the live Google Finance USD/COP quote page
-- while keeping source_type = 'usd_cop' (Oracle continues fetching official TRM from datos.gov.co).
-- Idempotent for existing local and remote D1 databases.

UPDATE questions
SET source_name = 'Google Finance (USD/COP)',
    source_url = 'https://www.google.com/finance/quote/USD-COP',
    updated_at = datetime('now')
WHERE id = '2027-q03';
