select symbol, trading_date
from {{ ref('silver_daily_prices') }}
group by symbol, trading_date
having count(*) <> 1 or min(adjusted_close) <= 0
