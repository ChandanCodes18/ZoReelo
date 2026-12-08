const OrderModel = require('../models/order.model');

async function createOrder(req, res) {
  try {
    const { items, totalAmount } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ message: "Cart cannot be empty" });
    }

    // Map frontend items format to schema structure
    // Frontend structure: foodId, price, quantity
    const orderItems = items.map(item => ({
      food: item.foodId,
      quantity: item.quantity,
      price: item.price
    }));

    const order = await OrderModel.create({
      user: req.user._id,
      items: orderItems,
      totalAmount
    });

    res.status(201).json({
      message: "Order placed successfully!",
      order
    });
  } catch (error) {
    console.error("Order creation error:", error);
    res.status(500).json({
      message: "Failed to place order",
      error: error.message
    });
  }
}

module.exports = {
  createOrder
};
