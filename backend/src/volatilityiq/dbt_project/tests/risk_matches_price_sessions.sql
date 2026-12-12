with prices as (
    select symbol, trading_date from {{ ref('silver_daily_prices') }}
), risk as (
    select symbol, trading_date from {{ source('staged_snapshot', 'risk_input') }}
)
(select * from prices except select * from risk)
union all
(select * from risk except select * from prices)
