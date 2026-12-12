select
    price.symbol,
    price.trading_date,
    risk.log_return,
    risk.volatility_20,
    risk.volatility_30,
    risk.volatility_60,
    risk.volatility_90,
    risk.volatility_120,
    risk.volatility_252
from {{ ref('silver_daily_prices') }} as price
inner join {{ source('staged_snapshot', 'risk_input') }} as risk using (symbol, trading_date)
