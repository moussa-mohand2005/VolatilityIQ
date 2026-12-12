select price.*
from {{ ref('stg_daily_prices') }} as price
inner join {{ ref('dim_instrument') }} as asset using (symbol)
