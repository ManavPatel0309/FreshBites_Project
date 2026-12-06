
const db = require("../config/db");
const { calculateOrderPricing } = require("../services/orderPricing");

/* =========================
   HELPER: ORDER RESPONSE
========================= */
const formatOrderResponse = (order, items = []) => {
  return {
    ...order,
    orderId: order.id,
    isActive: Boolean(order.is_active),
    orderDate: order.order_date,
    paymentMethod: order.payment_method,
    pinCode: order.pin_code,
    customerName: order.customer_name,
    riderName: order.rider_name || "",
    riderPhone: order.rider_phone || "",
    riderVehicle: order.rider_vehicle || "",
    cartItems: items,
    items,
  };
};

/* =========================
   PLACE ORDER - SECURE PRICING
========================= */
exports.placeOrder = async (req, res) => {
  let connection;

  try {
    const userId = req.user.id;

    const {
      name,
      phone,
      address,
      city,
      state,
      pinCode,
      paymentMethod,
      cartItems,
    } = req.body;

    // 1. Validate delivery information
    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof phone !== "string" ||
      !phone.trim() ||
      typeof address !== "string" ||
      !address.trim() ||
      typeof city !== "string" ||
      !city.trim() ||
      typeof state !== "string" ||
      !state.trim() ||
      typeof pinCode !== "string" ||
      !pinCode.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Complete delivery information is required",
      });
    }

    // 2. Validate payment method
    const allowedMethods = ["cod", "wallet", "upi", "card"];

    if (!allowedMethods.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment method",
      });
    }

    // 3. Calculate verified cart prices using database records
    let pricing;

    try {
      pricing = await calculateOrderPricing(cartItems);
    } catch (pricingError) {
      const clientErrors = [
        "Invalid or empty cart",
        "Invalid food ID or quantity",
        "One or more food items are unavailable",
        "Invalid food price in database",
      ];

      if (clientErrors.includes(pricingError.message)) {
        return res.status(400).json({
          success: false,
          message: pricingError.message,
        });
      }

      throw pricingError;
    }

    const {
      orderItems,
      subtotal,
      gst,
      deliveryFee,
      discount,
      total,
      totalCents,
    } = pricing;

    // 7. Begin MySQL transaction
    connection = await db.getConnection();

    await connection.beginTransaction();

    // Lock user record while checking wallet
    const [users] = await connection.query(
      `SELECT id, email, wallet_balance
       FROM users
       WHERE id = ?
       FOR UPDATE`,
      [userId]
    );

    if (users.length === 0) {
      await connection.rollback();

      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const user = users[0];

    // 8. Check active orders
    const [activeOrders] = await connection.query(
      `SELECT id
       FROM orders
       WHERE user_id = ?
       AND is_active = 1
       AND status NOT IN ('Delivered âœ…', 'Cancelled âŒ')`,
      [userId]
    );

    if (activeOrders.length > 0) {
      await connection.rollback();

      return res.status(400).json({
        success: false,
        message: "You already have one active order",
      });
    }

    // 9. Secure wallet payment
    if (paymentMethod === "wallet") {
      const walletBalanceCents = Math.round(
        Number(user.wallet_balance || 0) * 100
      );

      if (
        !Number.isSafeInteger(walletBalanceCents) ||
        walletBalanceCents < totalCents
      ) {
        await connection.rollback();

        return res.status(400).json({
          success: false,
          message: "Insufficient wallet balance",
        });
      }

      const newBalanceCents =
        walletBalanceCents - totalCents;

      await connection.query(
        "UPDATE users SET wallet_balance = ? WHERE id = ?",
        [newBalanceCents / 100, userId]
      );

      await connection.query(
        `INSERT INTO wallet_transactions
         (
           user_id,
           type,
           amount,
           old_balance,
           new_balance,
           payment_method,
           note
         )
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          "deduct",
          total,
          walletBalanceCents / 100,
          newBalanceCents / 100,
          "wallet",
          "Order payment",
        ]
      );
    }

    // 10. Find available rider
    const [availableRiders] = await connection.query(
      `SELECT id, name, phone, vehicle
       FROM riders
       WHERE LOWER(TRIM(status)) = 'available'
       AND (
         assigned_order_id IS NULL
         OR assigned_order_id = 0
       )
       ORDER BY id ASC
       LIMIT 1
       FOR UPDATE`
    );

    const rider = availableRiders[0] || null;
    const riderId = rider ? rider.id : null;

    // 11. Insert order with server-calculated totals
    const [orderResult] = await connection.query(
      `INSERT INTO orders
       (
        user_id,
        user_email,
        customer_name,
        phone,
        address,
        city,
        state,
        pin_code,
        payment_method,
        subtotal,
        gst,
        delivery_fee,
        discount,
        total,
        status,
        is_active,
        rider_id,
        order_date
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        userId,
        user.email,
        name.trim(),
        phone.trim(),
        address.trim(),
        city.trim(),
        state.trim(),
        pinCode.trim(),
        paymentMethod,
        subtotal,
        gst,
        deliveryFee,
        discount,
        total,
        "Preparing ðŸ³",
        1,
        riderId,
      ]
    );

    const orderId = orderResult.insertId;

    // 12. Insert verified order items
    for (const item of orderItems) {
      await connection.query(
        `INSERT INTO order_items
         (
           order_id,
           food_id,
           title,
           price,
           quantity,
           image
         )
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          item.foodId,
          item.title,
          item.price,
          item.quantity,
          item.image,
        ]
      );
    }

    // 13. Assign rider
    if (riderId) {
      await connection.query(
        `UPDATE riders
         SET status = 'Busy',
             assigned_order_id = ?
         WHERE id = ?`,
        [orderId, riderId]
      );
    }

    // 14. Retrieve saved order
    const [orders] = await connection.query(
      `SELECT
        o.*,
        r.name AS rider_name,
        r.phone AS rider_phone,
        r.vehicle AS rider_vehicle
       FROM orders o
       LEFT JOIN riders r ON o.rider_id = r.id
       WHERE o.id = ?`,
      [orderId]
    );

    const [items] = await connection.query(
      "SELECT * FROM order_items WHERE order_id = ?",
      [orderId]
    );

    // 15. Commit transaction
    await connection.commit();

    const finalOrder = formatOrderResponse(
      orders[0],
      items
    );

    return res.status(201).json({
      success: true,
      message: riderId
        ? "Order placed and rider assigned"
        : "Order placed, no rider available",
      order: finalOrder,
    });

  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Order rollback failed:", rollbackError);
      }
    }

    console.error("Place Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to place order",
    });

  } finally {
    if (connection) {
      connection.release();
    }
  }
};

/* =========================
   GET MY ORDERS
========================= */
exports.getMyOrders = async (req, res) => {
  try {
    const userId = req.user.id;

    const [orders] = await db.query(
      `SELECT
        o.*,
        r.name AS rider_name,
        r.phone AS rider_phone,
        r.vehicle AS rider_vehicle
       FROM orders o
       LEFT JOIN riders r ON o.rider_id = r.id
       WHERE o.user_id = ?
       ORDER BY o.id DESC`,
      [userId]
    );

    const [items] = await db.query(
      `SELECT oi.*
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       WHERE o.user_id = ?`,
      [userId]
    );

    const finalOrders = orders.map((order) => {
      const orderItems = items.filter(
        (item) =>
          Number(item.order_id) === Number(order.id)
      );

      return formatOrderResponse(order, orderItems);
    });

    return res.status(200).json({
      success: true,
      orders: finalOrders,
    });

  } catch (error) {
    console.error("Get My Orders Error:", error);

    return res.status(500).json({
      success: false,
      message: "Orders fetch failed",
    });
  }
};

/* =========================
   UPDATE ORDER STATUS
========================= */
exports.updateOrderStatus = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: "Status is required",
      });
    }

    const [orders] = await db.query(
      "SELECT * FROM orders WHERE id = ? AND user_id = ?",
      [id, userId]
    );

    if (orders.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const isActive =
      status !== "Delivered âœ…" &&
      status !== "Cancelled âŒ"
        ? 1
        : 0;

    const deliveredAt =
      status === "Delivered âœ…" ? new Date() : null;

    const cancelledAt =
      status === "Cancelled âŒ" ? new Date() : null;

    await db.query(
      `UPDATE orders
       SET status = ?,
           is_active = ?,
           delivered_at = ?,
           cancelled_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        status,
        isActive,
        deliveredAt,
        cancelledAt,
        id,
        userId,
      ]
    );

    if (
      status === "Delivered âœ…" ||
      status === "Cancelled âŒ"
    ) {
      await db.query(
        `UPDATE riders
         SET status = 'Available',
             assigned_order_id = NULL
         WHERE assigned_order_id = ?`,
        [id]
      );
    }

    const [updatedOrders] = await db.query(
      `SELECT
        o.*,
        r.name AS rider_name,
        r.phone AS rider_phone,
        r.vehicle AS rider_vehicle
       FROM orders o
       LEFT JOIN riders r ON o.rider_id = r.id
       WHERE o.id = ?`,
      [id]
    );

    const [items] = await db.query(
      "SELECT * FROM order_items WHERE order_id = ?",
      [id]
    );

    return res.status(200).json({
      success: true,
      message: "Order status updated",
      order: formatOrderResponse(updatedOrders[0], items),
    });

  } catch (error) {
    console.error("Update Order Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Order status update failed",
    });
  }
};
