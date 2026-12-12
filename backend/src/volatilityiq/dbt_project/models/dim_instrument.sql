select
    asset.symbol,
    asset.name,
    asset.asset_type,
    asset.currency,
    asset.market,
    asset.sector,
    min(price.trading_date) as first_session,
    max(price.trading_date) as last_session,
    count(price.trading_date) as observations
from {{ source('staged_snapshot', 'instrument_input') }} as asset
left join {{ ref('stg_daily_prices') }} as price using (symbol)
group by asset.symbol, asset.name, asset.asset_type, asset.currency, asset.market, asset.sector
