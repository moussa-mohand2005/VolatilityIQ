select symbol, trading_date
from {{ source('staged_snapshot', 'risk_input') }}
group by symbol, trading_date
having count(*) <> 1
