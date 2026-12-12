{{ config(materialized='view') }}

select
    cast(symbol as varchar) as symbol,
    cast(trading_date as date) as trading_date,
    cast(open as double) as open,
    cast(high as double) as high,
    cast(low as double) as low,
    cast(close as double) as close,
    cast(adjusted_close as double) as adjusted_close,
    cast(volume as double) as volume
from {{ source('staged_snapshot', 'price_input') }}
