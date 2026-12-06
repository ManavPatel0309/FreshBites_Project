const Razorpay = require("razorpay");
const crypto = require("crypto");
const db = require("../config/db");
const { calculateOrderPricing } = require("../services/orderPricing");

const getRazorpay = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_SECRET) {
    throw new Error("Razorpay credentials are not configured");
  }

  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_SECRET,
  });
};

const runQuery = async (sql, params = []) => {
  const [rows] = await db.query(sql, params);
  return rows;
};

const safeHexEqual = (expectedHex, receivedHex) => {
  if (
    typeof expectedHex !== "string" ||
    typeof receivedHex !== "string" ||
    !/^[a-f0-9]{64}$/i.test(expectedHex) ||
    !/^[a-f0-9]{64}$/i.test(receivedHex)
  ) {
    return false;
  }

  const expected = Buffer.from(expectedHex, "hex");
  const received = Buffer.from(receivedHex, "hex");

  return (
    expected.length === received.length &&
    crypto.timingSafeEqual(expected, received)
  );
};

const formatOrderResponse = (order, items = []) => ({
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
});

const getOrderResponse = async (executor, orderId) => {
  const [orders] = await executor.query(
    `SELECT o.*, r.name AS rider_name, r.phone AS rider_phone,
            r.vehicle AS rider_vehicle
     FROM orders o
     LEFT JOIN riders r ON o.rider_id = r.id
     WHERE o.id = ?`,
    [orderId]
  );

  if (!orders.length) return null;

  const [items] = await executor.query(
    "SELECT * FROM order_items WHERE order_id = ?",
    [orderId]
  );

  return formatOrderResponse(orders[0], items);
};

/*
 * Create a FreshBites order only after payment verification.
 * Database transactions and payment row locking prevent duplicate orders
 * when frontend verification and webhooks arrive for the same payment.
 */
const createFreshBitesOrderFromPaidPayment = async (
  paymentRecord,
  razorpayPayment
) => {
  const pendingOrder = JSON.parse(
    paymentRecord.pending_order_json || "{}"
  );

  const pricing = await calculateOrderPricing(pendingOrder.cartItems);

  const expectedAmountPaise = Math.round(
    Number(paymentRecord.amount) * 100
  );

  if (
    !Number.isSafeInteger(expectedAmountPaise) ||
    pricing.totalCents !== expectedAmountPaise ||
    paymentRecord.currency !== "INR" ||
    razorpayPayment.order_id !== paymentRecord.razorpay_order_id ||
    Number(razorpayPayment.amount) !== expectedAmountPaise ||
    razorpayPayment.currency !== "INR" ||
    razorpayPayment.status !== "captured" ||
    razorpayPayment.captured !== true
  ) {
    throw new Error("Payment details do not match the order");
  }

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [lockedPayments] = await connection.query(
      "SELECT * FROM payment_orders WHERE id = ? FOR UPDATE",
      [paymentRecord.id]
    );

    if (!lockedPayments.length) {
      throw new Error("Payment record not found");
    }

    const lockedPayment = lockedPayments[0];

    if (lockedPayment.freshbites_order_id) {
      if (lockedPayment.razorpay_payment_id !== razorpayPayment.id) {
        throw new Error("Payment record is already linked to a different payment");
      }

      const existing = await getOrderResponse(
        connection,
        lockedPayment.freshbites_order_id
      );

      await connection.commit();

      if (!existing) {
        throw new Error("Previously created order could not be found");
      }

      return existing;
    }

    if (
      lockedPayment.status === "paid" ||
      (lockedPayment.razorpay_payment_id &&
        lockedPayment.razorpay_payment_id !== razorpayPayment.id)
    ) {
      throw new Error("This payment has already been processed");
    }

    // Lock the customer row to serialize order creation for this customer.
    const [users] = await connection.query(
      "SELECT id, email FROM users WHERE id = ? FOR UPDATE",
      [lockedPayment.user_id]
    );

    if (!users.length) {
      throw new Error("User not found");
    }

    const activeOrders = await connection.query(
      `SELECT id FROM orders
   WHERE user_id = ?
   AND is_active = 1
   AND LOWER(TRIM(status)) NOT LIKE 'delivered%'
   AND LOWER(TRIM(status)) NOT LIKE 'cancelled%'
   LIMIT 1`,
      [lockedPayment.user_id]
    );

    if (activeOrders[0].length) {
      throw new Error("You already have one active order");
    }

    const [availableRiders] = await connection.query(
      `SELECT id, name, phone, vehicle
       FROM riders
       WHERE LOWER(TRIM(status)) = 'available'
       AND (assigned_order_id IS NULL OR assigned_order_id = 0)
       ORDER BY id ASC
       LIMIT 1 FOR UPDATE`,
      []
    );

    const riderId = availableRiders.length
      ? availableRiders[0].id
      : null;

    const address = pendingOrder;
    const actualPaymentMethod = String(
      razorpayPayment.method || ""
    ).toLowerCase();

    const allowedPaymentMethods = [
      "card",
      "upi",
      "netbanking",
      "wallet",
      "emi",
      "paylater",
      "bank_transfer",
    ];

    const paymentMethod = allowedPaymentMethods.includes(
      actualPaymentMethod
    )
      ? actualPaymentMethod
      : "online";

    const [insertResult] = await connection.query(
      `INSERT INTO orders
       (user_id, user_email, customer_name, phone, address, city, state,
        pin_code, payment_method, subtotal, gst, delivery_fee, discount,
        total, status, is_active, rider_id, order_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        lockedPayment.user_id,
        users[0].email,
        address.name,
        address.phone,
        address.address,
        address.city,
        address.state,
        address.pinCode,
        paymentMethod,
        pricing.subtotal,
        pricing.gst,
        pricing.deliveryFee,
        pricing.discount,
        pricing.total,
        "Preparing 🍳",
        1,
        riderId,
      ]
    );

    const orderId = insertResult.insertId;

    for (const item of pricing.orderItems) {
      await connection.query(
        `INSERT INTO order_items
         (order_id, food_id, title, price, quantity, image)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          item.foodId,
          item.title,
          item.price,
          item.quantity,
          item.image || "",
        ]
      );
    }

    if (riderId) {
      await connection.query(
        `UPDATE riders
         SET status = 'Busy', assigned_order_id = ?
         WHERE id = ?`,
        [orderId, riderId]
      );
    }

    await connection.query(
      `UPDATE payment_orders
       SET status = 'paid',
           razorpay_payment_id = ?,
           freshbites_order_id = ?,
           paid_at = NOW()
       WHERE id = ?`,
      [razorpayPayment.id, orderId, lockedPayment.id]
    );

    const orderResponse = await getOrderResponse(
      connection,
      orderId
    );

    await connection.commit();

    return orderResponse;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const fetchAndValidateRazorpayPayment = async (
  paymentId,
  paymentRecord
) => {
  const razorpay = getRazorpay();

  const payment = await razorpay.payments.fetch(paymentId);

  const expectedAmountPaise = Math.round(
    Number(paymentRecord.amount) * 100
  );

  if (
    payment.order_id !== paymentRecord.razorpay_order_id ||
    Number(payment.amount) !== expectedAmountPaise ||
    payment.currency !== "INR" ||
    payment.status !== "captured" ||
    payment.captured !== true
  ) {
    throw new Error(
      "Razorpay payment is not captured or does not match the order"
    );
  }

  return payment;
};

/* =========================
   CREATE RAZORPAY ORDER
========================= */

exports.createOrder = async (req, res) => {
  try {
    const userId = req.user.id;

    const pendingOrder = req.body.order || req.body;
    const addressData = pendingOrder.addressData || pendingOrder;

    const {
      name,
      phone,
      address,
      city,
      state,
      pinCode,
    } = addressData;

    const paymentMethod = String(
      pendingOrder.paymentMethod || ""
    ).toLowerCase();

    if (!["upi", "card"].includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment method",
      });
    }

    if (
      ![name, phone, address, city, state, pinCode].every(
        (value) =>
          typeof value === "string" &&
          value.trim().length > 0
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Complete delivery details are required",
      });
    }

    // Recalculate all prices using the database.
    const pricing = await calculateOrderPricing(
      pendingOrder.cartItems
    );

    const trustedPendingOrder = {
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      city: city.trim(),
      state: state.trim(),
      pinCode: pinCode.trim(),
      paymentMethod,
      cartItems: pricing.orderItems.map((item) => ({
        id: item.foodId,
        quantity: item.quantity,
      })),
    };

    const receipt = `FB_${userId}_${Date.now()}`;

    const razorpay = getRazorpay();

    const razorpayOrder = await razorpay.orders.create({
      amount: pricing.totalCents,
      currency: "INR",
      receipt,
      notes: {
        user_id: String(userId),
        app: "Fresh Bites",
      },
    });

    await runQuery(
      `INSERT INTO payment_orders
       (receipt, razorpay_order_id, user_id, amount,
        currency, status, pending_order_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        receipt,
        razorpayOrder.id,
        userId,
        pricing.total,
        "INR",
        "created",
        JSON.stringify(trustedPendingOrder),
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Razorpay order created",
      keyId: process.env.RAZORPAY_KEY_ID,
      receipt,
      razorpayOrder,
      order: razorpayOrder,
    });
  } catch (error) {
    console.error("Create Razorpay Order Error:", error);

    return res.status(400).json({
      success: false,
      message:
        "Unable to create payment order. Check your cart and delivery details.",
    });
  }
};

/* =========================
   VERIFY FRONTEND PAYMENT
========================= */


exports.verifyPayment = async (req, res) => {
  try {
    const userId = req.user.id;

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_signature !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment verification data missing",
      });
    }

    if (!process.env.RAZORPAY_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured",
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_SECRET)
      .update(
        `${razorpay_order_id}|${razorpay_payment_id}`
      )
      .digest("hex");

    if (
      !safeHexEqual(
        expectedSignature,
        razorpay_signature
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment signature",
      });
    }

    const paymentRows = await runQuery(
      `SELECT * FROM payment_orders
       WHERE razorpay_order_id = ? AND user_id = ?`,
      [razorpay_order_id, userId]
    );

    if (!paymentRows.length) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
    }

    // Get the payment record from the database.
    const paymentRecord = paymentRows[0];

    // Fetch payment directly from Razorpay and verify its status.
    const razorpayPayment =
      await fetchAndValidateRazorpayPayment(
        razorpay_payment_id,
        paymentRecord
      );

    const order =
      await createFreshBitesOrderFromPaidPayment(
        paymentRecord,
        razorpayPayment
      );

    return res.status(200).json({
      success: true,
      message: "Payment verified and order placed",
      order,
    });
  } catch (error) {
    console.error("Verify Payment Error:", error);

    return res.status(500).json({
      success: false,
      message: "Payment verification could not be completed",
    });
  }
};

/* =========================
   RAZORPAY WEBHOOK
   Subscribe to payment.captured
========================= */

exports.razorpayWebhook = async (req, res) => {
  try {
    const webhookSecret =
      process.env.RAZORPAY_WEBHOOK_SECRET;

    const signature =
      req.headers["x-razorpay-signature"];

    if (!webhookSecret) {
      return res.status(500).json({
        success: false,
        message: "Webhook is not configured",
      });
    }

    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Raw webhook body is required",
      });
    }

    const rawBody = req.body.toString("utf8");

    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(req.body)
      .digest("hex");

    if (
      !safeHexEqual(expectedSignature, signature)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid webhook signature",
      });
    }

    const event = JSON.parse(rawBody);

    if (event.event !== "payment.captured") {
      return res.status(200).json({
        success: true,
        message: "Webhook ignored",
      });
    }

    const paymentEntity =
      event.payload?.payment?.entity;

    const paymentId = paymentEntity?.id;
    const razorpayOrderId = paymentEntity?.order_id;

    if (!paymentId || !razorpayOrderId) {
      return res.status(200).json({
        success: true,
        message: "No payment entity to process",
      });
    }

    const paymentRows = await runQuery(
      `SELECT * FROM payment_orders
       WHERE razorpay_order_id = ?`,
      [razorpayOrderId]
    );

    if (!paymentRows.length) {
      return res.status(200).json({
        success: true,
        message: "Payment record not found; ignored",
      });
    }

    const paymentRecord = paymentRows[0];

    if (
      paymentRecord.razorpay_payment_id &&
      paymentRecord.razorpay_payment_id !== paymentId
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment does not match this order",
      });
    }
    // Handle duplicate webhook deliveries safely.
    if (paymentRecord.freshbites_order_id) {
      if (
        paymentRecord.status !== "paid" ||
        paymentRecord.razorpay_payment_id !== paymentId
      ) {
        return res.status(400).json({
          success: false,
          message: "Payment does not match the existing order",
        });
      }

      const existingOrderRows = await runQuery(
        "SELECT id FROM orders WHERE id = ? LIMIT 1",
        [paymentRecord.freshbites_order_id]
      );

      if (!existingOrderRows.length) {
        throw new Error("Previously linked order could not be found");
      }

      return res.status(200).json({
        success: true,
        message: "Duplicate webhook ignored; order already created",
      });
    }

    const razorpayPayment =
      await fetchAndValidateRazorpayPayment(
        paymentId,
        paymentRecord
      );

    await createFreshBitesOrderFromPaidPayment(
      paymentRecord,
      razorpayPayment
    );

    return res.status(200).json({
      success: true,
      message: "Payment webhook processed",
    });
  } catch (error) {
    console.error("Razorpay Webhook Error:", error);

    return res.status(500).json({
      success: false,
      message: "Webhook processing failed",
    });
  }
};


/* =========================
   CREATE WALLET TOP-UP ORDER
========================= */

exports.createWalletOrder = async (req, res) => {
  try {
    const userId = req.user.id;
    const amount = Number(req.body.amount);

    if (
      !Number.isFinite(amount) ||
      amount < 1 ||
      amount > 50000
    ) {
      return res.status(400).json({
        success: false,
        message: "Wallet amount must be between ₹1 and ₹50,000",
      });
    }

    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured",
      });
    }

    const roundedAmount = Math.round(amount * 100) / 100;
    const amountPaise = Math.round(roundedAmount * 100);

    const receipt = `FW_${userId}_${Date.now()}_${crypto
      .randomBytes(4)
      .toString("hex")}`;

    const razorpay = getRazorpay();

    const razorpayOrder = await razorpay.orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt,
      notes: {
        user_id: String(userId),
        purpose: "wallet_topup",
      },
    });

    await db.query(
      `INSERT INTO wallet_payment_orders
       (receipt, razorpay_order_id, user_id, amount, currency, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        receipt,
        razorpayOrder.id,
        userId,
        roundedAmount,
        "INR",
        "created",
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Wallet payment order created",
      keyId: process.env.RAZORPAY_KEY_ID,
      receipt,
      razorpayOrder,
    });
  } catch (error) {
    console.error("Create Wallet Order Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create wallet payment order",
    });
  }
};


/* =========================
   CHECK PAYMENT STATUS
========================= */

exports.getPaymentStatus = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const paymentRows = await runQuery(
      `SELECT * FROM payment_orders
       WHERE user_id = ?
       AND (razorpay_order_id = ? OR receipt = ?)`,
      [userId, id, id]
    );

    if (!paymentRows.length) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
    }

    const paymentRecord = paymentRows[0];

    let order = null;

    if (paymentRecord.freshbites_order_id) {
      order = await getOrderResponse(
        db,
        paymentRecord.freshbites_order_id
      );
    }

    return res.status(200).json({
      success: true,
      paymentStatus: paymentRecord.status,
      razorpayOrderId: paymentRecord.razorpay_order_id,
      razorpayPaymentId: paymentRecord.razorpay_payment_id,
      freshbitesOrderId:
        paymentRecord.freshbites_order_id,
      order,
    });
  } catch (error) {
    console.error("Payment Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Payment status could not be fetched",
    });
  }
};


/* =========================
   VERIFY WALLET TOP-UP PAYMENT
========================= */

exports.verifyWalletPayment = async (req, res) => {
  let connection;

  try {
    const userId = req.user.id;

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_signature !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment verification data missing",
      });
    }

    if (!process.env.RAZORPAY_SECRET) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured",
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (!safeHexEqual(expectedSignature, razorpay_signature)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment signature",
      });
    }

    const [paymentRows] = await db.query(
      `SELECT * FROM wallet_payment_orders
       WHERE razorpay_order_id = ? AND user_id = ?`,
      [razorpay_order_id, userId]
    );

    if (!paymentRows.length) {
      return res.status(404).json({
        success: false,
        message: "Wallet payment record not found",
      });
    }

    const paymentRecord = paymentRows[0];

    if (
      paymentRecord.razorpay_payment_id &&
      paymentRecord.razorpay_payment_id !== razorpay_payment_id
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment does not match this wallet order",
      });
    }

    const razorpayPayment =
      await fetchAndValidateRazorpayPayment(
        razorpay_payment_id,
        paymentRecord
      );

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [lockedRows] = await connection.query(
      `SELECT * FROM wallet_payment_orders
       WHERE id = ? FOR UPDATE`,
      [paymentRecord.id]
    );

    if (!lockedRows.length) {
      throw new Error("Wallet payment record not found");
    }

    const lockedPayment = lockedRows[0];

    if (lockedPayment.status === "paid") {
      if (
        lockedPayment.razorpay_payment_id !== razorpay_payment_id
      ) {
        throw new Error("Wallet payment already processed");
      }

      const [existingUsers] = await connection.query(
        "SELECT wallet_balance FROM users WHERE id = ?",
        [userId]
      );

      await connection.commit();

      return res.status(200).json({
        success: true,
        message: "Wallet payment already credited",
        walletBalance: Number(existingUsers[0].wallet_balance || 0),
      });
    }

    const [users] = await connection.query(
      "SELECT id, wallet_balance FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );

    if (!users.length) {
      throw new Error("User not found");
    }

    const oldBalance = Number(users[0].wallet_balance || 0);
    const addAmount = Number(lockedPayment.amount);
    const newBalance = Math.round((oldBalance + addAmount) * 100) / 100;

    const allowedMethods = [
      "card",
      "upi",
      "netbanking",
      "wallet",
      "emi",
      "paylater",
      "bank_transfer",
    ];

    const actualMethod = String(
      razorpayPayment.method || ""
    ).toLowerCase();

    const paymentMethod = allowedMethods.includes(actualMethod)
      ? actualMethod
      : "online";

    await connection.query(
      "UPDATE users SET wallet_balance = ? WHERE id = ?",
      [newBalance, userId]
    );

    await connection.query(
      `INSERT INTO wallet_transactions
       (user_id, type, amount, old_balance, new_balance, payment_method, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        "add",
        addAmount,
        oldBalance,
        newBalance,
        paymentMethod,
        `Verified Razorpay wallet top-up: ${paymentRecord.receipt}`,
      ]
    );

    await connection.query(
      `UPDATE wallet_payment_orders
       SET status = 'paid',
           razorpay_payment_id = ?,
           paid_at = NOW()
       WHERE id = ?`,
      [razorpay_payment_id, lockedPayment.id]
    );

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: "Wallet payment verified and credited",
      walletBalance: newBalance,
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Verify Wallet Payment Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Wallet payment verification could not be completed",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};
