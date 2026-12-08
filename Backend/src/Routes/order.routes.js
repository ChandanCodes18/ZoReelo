const express = require('express');
const router = express.Router();
const orderController = require('../controller/order.controller');
const authMiddleware = require('../middlewares/auth.middleware');

// Protect order creation so only logged in users can order
router.post('/', authMiddleware.authUserMiddleware, orderController.createOrder);

module.exports = router;
