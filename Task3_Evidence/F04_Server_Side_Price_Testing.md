# CodeAlpha Task 3 - Security Testing

## Finding F-04: Client-Controlled Order Pricing

### Fix Applied
- Implemented server-side order pricing in orderPricing.js.
- Retrieves food prices directly from the database.
- Ignores client-submitted prices.
- Validates food IDs and quantities.
- Rejects duplicate and unavailable food items.
- Calculates subtotal, GST, delivery fee, discount, and final total on the backend.

### Testing Results

| Test | Result |
|---|---|
| Manipulated client-price test | PASS - Backend used database price |
| Database food-price lookup | PASS - Code reviewed |
| Quantity and food ID validation | PASS - Code reviewed |
| Server-side total calculation | PASS - Code reviewed |

### Additional Test Information
Test order #14 was created during the manipulated-price test and subsequently cancelled.

### Status
F-04 fix implemented. Manipulated client-price test passed.
