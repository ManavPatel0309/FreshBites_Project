const db = require("../config/db");

const calculateOrderPricing = async (cartItems) => {
  if (
    !Array.isArray(cartItems) ||
    cartItems.length === 0 ||
    cartItems.length > 50
  ) {
    throw new Error("Invalid or empty cart");
  }

  const seenIds = new Set();
  const requestedItems = [];

  for (const item of cartItems) {
    const foodId = Number(item?.dbId ?? item?.id);
    const quantity = Number(item?.quantity ?? item?.qty);

    if (
      !Number.isSafeInteger(foodId) ||
      foodId <= 0 ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      seenIds.has(foodId)
    ) {
      throw new Error("Invalid food ID or quantity");
    }

    seenIds.add(foodId);
    requestedItems.push({ foodId, quantity });
  }

  const placeholders = requestedItems.map(() => "?").join(",");

  const [foods] = await db.query(
    `SELECT id, name, price, image
     FROM foods
     WHERE id IN (${placeholders})`,
    requestedItems.map((item) => item.foodId)
  );

  if (foods.length !== requestedItems.length) {
    throw new Error("One or more food items are unavailable");
  }

  const foodMap = new Map(
    foods.map((food) => [Number(food.id), food])
  );

  const orderItems = requestedItems.map((item) => {
    const food = foodMap.get(item.foodId);
    const priceCents = Math.round(Number(food.price) * 100);

    if (!Number.isSafeInteger(priceCents) || priceCents < 0) {
      throw new Error("Invalid food price in database");
    }

    return {
      foodId: food.id,
      title: food.name,
      price: priceCents / 100,
      priceCents,
      quantity: item.quantity,
      image: food.image || "",
    };
  });

  const subtotalCents = orderItems.reduce(
    (sum, item) => sum + item.priceCents * item.quantity,
    0
  );

  const gstCents = Math.round(subtotalCents * 0.05);
  const deliveryFeeCents = 3000;
  const discountCents = subtotalCents >= 50000 ? 5000 : 0;

  const totalCents =
    subtotalCents + gstCents + deliveryFeeCents - discountCents;

  return {
    orderItems,
    cartItems: orderItems.map(({ priceCents, ...item }) => item),
    subtotal: subtotalCents / 100,
    gst: gstCents / 100,
    deliveryFee: deliveryFeeCents / 100,
    discount: discountCents / 100,
    total: totalCents / 100,
    totalCents,
  };
};

module.exports = { calculateOrderPricing };
