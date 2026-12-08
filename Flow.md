# Zoreelo — User & System Flows

This document traces every implemented user flow in **Zoreelo** directly from the frontend routes, contexts, and backend controllers/middlewares.

---

## 1. Application Bootstrap & Session Hydration Flow

When any route loads in the browser:

1. `main.jsx` mounts `<App />`, which wraps `<Approutes />` in `<AuthProvider>` and `<CartProvider>`.
2. **Cart Hydration (`CartContext`)**: Synchronously reads `localStorage.getItem('zoreelo-cart')` on initialization to restore any previously added cart items.
3. **Auth Hydration (`AuthContext`)**:
   - Initializes `loading = true`, `currentUser = null`, `userRole = null`.
   - Runs `checkAuthStatus()` inside `useEffect`, sending `GET /api/auth/me` (with `withCredentials: true` and any `Authorization: Bearer` token from `localStorage` attached by `api.js`).
   - **Backend (`auth.controller.js -> getMe`)**:
     - Reads `req.cookies.token`.
     - If missing or invalid JWT, returns `200 { user: null, role: null }`.
     - If valid, checks `decoded.role`:
       - `'partner'` -> queries `Partner` (excluding `Password`) -> returns `{ user: partner, role: 'partner' }`.
       - Otherwise -> queries `User` (excluding `Password`) -> returns `{ user, role: 'user' }`.
   - `AuthContext` updates `currentUser` and `userRole`, then sets `loading = false`.

---

## 2. Customer Authentication Flows

### 2.1 Customer Registration (`/user/register` -> `UserRegister.jsx`)
1. Customer fills **Full Name**, **Email**, **Phone**, and **Password** and submits the form.
2. Frontend sets `loading = true` and sends `POST /api/auth/user/register` with `{ name, email, phone, password }`.
3. Backend (`registerUSer`):
   - Validates all 4 fields (accepts lowercase or PascalCase keys); returns `400` if any are missing.
   - Checks `User.findOne({ Email: userEmail })`; returns `400 "User already exists"` on duplicate.
   - Hashes password with `bcrypt.hash(userPassword, 10)` and inserts the `User` document.
   - Signs a 7-day JWT `{ id: NewUSer._id, role: 'user' }`.
   - Sets `token` cookie (`httpOnly: true`, `secure: NODE_ENV === 'production'`, `sameSite: 'strict'`, `maxAge: 7 days`) and returns `201 { message, user }`.
4. Frontend calls `loginUser(data.user, 'user')` to update `AuthContext` and navigates to `/`.
5. On error, displays the error banner inline.

### 2.2 Customer Login (`/user/login` -> `UserLogin.jsx`)
1. Customer enters **Email** and **Password** and submits.
2. Frontend sends `POST /api/auth/user/login` with `{ email, password }`.
3. Backend (`LoginUser`):
   - Validates required fields (`400` if missing).
   - Finds `User` by `Email` and compares password via `bcrypt.compare(...)` (`400 "Invalid Email or Password"` on mismatch).
   - Signs a 7-day JWT `{ id: user._id, role: 'user' }`, sets `token` cookie (`sameSite: 'strict'`), and returns `200 { message, user }`.
4. Frontend calls `loginUser(response.data.user, 'user')` and navigates to `/`.
5. On error, triggers a browser `alert(...)` with the error message.

---

## 3. Food Partner Authentication Flows

### 3.1 Partner Registration (`/food-partner/register` -> `PartnerRegister.jsx`)
1. Partner fills **Restaurant Name**, **Owner Name**, **Email**, **Phone**, **Address**, **Cuisine Type**, **Password**, and **Confirm Password**.
2. Frontend validates `password === confirmPassword` locally (shows inline error if mismatched).
3. Frontend sends `POST /api/auth/food-Partner/register`.
4. Backend (`registerFoodPartner`):
   - Validates all 7 required fields (`400` if any missing).
   - Checks `Partner.findOne({ Email: partnerEmail })` (`400 "Food Partner already exists"` if found).
   - Hashes password with `bcrypt` (10 rounds) and creates `Partner` document.
   - Signs a 7-day JWT `{ id: FoodPartner._id, role: 'partner' }`.
   - Sets `token` cookie (`sameSite: 'strict'`, 7 days) and returns `201 { message, token, FoodPartner }`.
5. Frontend stores `token` and `userType: 'partner'` in `localStorage`, calls `loginUser(data.FoodPartner, 'partner')`, and navigates to `/create-food`.

### 3.2 Partner Login (`/food-partner/login` -> `PartnerLogin.jsx`)
1. Partner enters **Email** and **Password** and submits.
2. Frontend sends `POST /api/auth/food-Partner/login`.
3. Backend (`loginFoodPartner`):
   - Validates credentials against `Partner` + `bcrypt.compare(...)`.
   - Signs 7-day JWT `{ id: user._id, role: 'partner' }`, sets `token` cookie (`sameSite: 'strict'`), and returns `200 { message, token, FoodPartner }`.
4. Frontend stores `token` and `userType: 'partner'` in `localStorage`, calls `loginUser(data.FoodPartner, 'partner')`, and navigates to `/create-food`.

---

## 4. Logout Flow

Triggered from the **Logout** button in the `Home.jsx` top bar when `currentUser` is truthy:

1. `Home.jsx` calls `logout()` from `AuthContext`.
2. `AuthContext` checks `userRole`:
   - If `'partner'` -> calls `GET /api/auth/food-Partner/logout` (`res.clearCookie("token")`).
   - Otherwise -> calls `GET /api/auth/user/logout` (`res.clearCookie("token", cookieOptions)`).
3. In the `finally` block, `AuthContext` resets `currentUser = null`, `userRole = null`, and `loading = false`.
4. Top bar switches back to displaying the **Login** link (`/user/login`).

---

## 5. Food Reels Discovery & Playback Flow (`/` -> `Home.jsx`)

```mermaid
sequenceDiagram
    participant U as Browser (Home.jsx)
    participant API as Express (/api/food)
    participant MW as authUserMiddleware
    participant DB as MongoDB (Food + Partner)
    participant CDN as ImageKit CDN

    U->>API: GET /api/food
    API->>MW: Verify cookie or Bearer token
    alt No token
        MW-->>U: 400 "Please login first !"
        U->>U: Show "No food reels yet" empty state
    else Valid token
        MW->>DB: Find user by decoded.id, attach req.user
        API->>DB: Food.find({}).populate("foodPartner")
        DB-->>API: foodItems[]
        API-->>U: 200 { foodItems }
        U->>CDN: Load video stream for active reel
        U->>U: IntersectionObserver (>=75%) plays active video & pauses others
    end
```

### Step-by-Step User Experience
1. On mount, `Home.jsx` displays `"Finding fresh plates"` in the top bar while calling `GET /api/food`.
2. **If items load**:
   - Top bar updates to `"Taste feed"`.
   - Reels render inside a full-viewport (`100vh`) vertical container (`scroll-snap-type: y mandatory`).
   - `IntersectionObserver` (`threshold: [0.75]`) watches each `<article className="reel">`. Whenever a reel is >= 75% visible, `activeIndex` updates: the active `<video>` plays (`muted`, `loop`, `playsInline`) and all other `<video>` elements pause.
   - Each reel overlays: Cuisine pill, Price chip (`Rs. <price>`), **Add to Cart** / **Added `<qty>`** button, dish `Name`, `description`, partner `restaurantName` & `Address`, and **Visit Store** link.
3. **If `foodItems` is empty or the API request fails (e.g., `400` when unauthenticated)**:
   - Renders `.empty-feed`: `"No food reels yet — Videos uploaded by food partners will appear here."`
4. **Top Bar Navigation**:
   - Logged out -> **Login** (`/user/login`).
   - Logged in as `'partner'` -> **Upload Reel** (`/create-food`) + **Logout**.
   - Logged in as `'user'` -> `Hi, <Fullname>` + **Logout**.

---

## 6. Food Partner Storefront & Deep-Link Flow (`/store/:partnerId` -> `PartnerStore.jsx`)

1. From any reel on `/`, user clicks **Visit Store**, navigating to `/store/:partnerId` with `router` `state` (`{ partner, featuredItem }`).
2. `PartnerStore.jsx` requests `GET /api/food?partnerId=${partnerId}` and additionally filters items client-side by `partnerId`.
3. Renders:
   - Fixed **Back** link returning to `/`.
   - Partner header showing `restaurantName`, `Address` (falling back to `location.state.partner` if API items are empty), `Total Food Items` count, and `"20K"` `Customers Served`.
   - **Taste Feed** 3-column grid of dish cards showing a paused first-frame preview (`${food.Video}#t=0.1`), price tag, dish name, and an **Add to Cart** button below each card.
4. **Deep-Link Back to Reel**: Clicking any dish card navigates to `/` with `state: { selectedFoodId: food._id }`. `Home.jsx` locates that dish's index in `reels`, scrolls smoothly to it (`scrollIntoView({ behavior: 'smooth' })`), and sets `activeIndex` to start playback.

---

## 7. Partner Food Reel Upload Flow (`/create-food` -> `CreateFood.jsx`)

```mermaid
flowchart TD
    A["Partner visits /create-food"] --> B{"ProtectedRoute Check"}
    B -->|"loading = true"| C["Render 'Checking credentials...'"]
    B -->|"!currentUser"| D["Redirect to /food-partner/login"]
    B -->|"userRole !== 'partner'"| E["Redirect to /"]
    B -->|"userRole === 'partner'"| F["Render CreateFood Form"]
    F --> G["Submit FormData (Name, Description, Price, Video)"]
    G --> H["POST /api/food (authFoodPartnerMiddleware + Multer memoryStorage)"]
    H -->|"Missing/Invalid Token"| I["401 Unauthorized"]
    H -->|"Valid Partner Token"| J["Validate File, Name, Price > 0"]
    J --> K["Upload buffer to ImageKit with UUID filename"]
    K --> L["Create Food document in MongoDB"]
    L --> M["201 Created -> Reset form & show success message"]
```

1. Route `/create-food` is wrapped in `<ProtectedRoute allowedRole="partner">`.
2. Partner fills **Food Name**, **Description** (optional), **Price** (`min="1"`), and selects a video file (`accept="video/*"`).
3. Client validates `name`, `price`, and `video` presence, builds a `FormData` payload (`Name`, `Description`, `Price`, `Video`), and sends `POST /api/food` with `Content-Type: multipart/form-data`.
4. Backend executes:
   - `authFoodPartnerMiddleware` (extracts cookie or Bearer token, verifies JWT, loads `req.foodPartner`).
   - `upload.single("Video")` (stores file bytes in `req.file.buffer`).
   - `createFood` controller (validates file, `Name`, and `price > 0`; uploads buffer via `storageServices.uploadFile(req.file.buffer, uuid())`; saves `Food` document with `foodPartner: req.foodPartner._id`).
5. On `201`, resets form inputs and displays `"Food item created successfully."`

---

## 8. Cart Management & Checkout Flow (`CartContext.jsx` & `CartDrawer.jsx`)

1. `<CartDrawer />` is mounted globally inside `<Router>` and renders its floating bag button (`.cart-fab`) whenever the user is on `/` or `/store/:partnerId`.
2. **Adding / Modifying Items**:
   - Clicking **Add to Cart** on `Home.jsx` or `PartnerStore.jsx` invokes `addToCart({ foodId, name, price, video, partnerId, partnerName })`.
   - If the `foodId` is already in `cartItems`, `quantity` increments by `1`; otherwise it is appended with `quantity: 1`.
   - `addToCart` automatically sets `isCartOpen = true`, sliding open the drawer.
   - Inside the drawer, the user can increment (`+`), decrement (`-`, auto-removing if quantity reaches `0`), or click **Remove**. Every change syncs to `localStorage` (`zoreelo-cart`).
3. **Checkout (`handleCheckout`)**:
   - **Guard 1 — Unauthenticated**: If `!currentUser`, alerts `"Please login as a customer to checkout!"`, closes the drawer, and navigates to `/user/login`.
   - **Guard 2 — Partner Role**: If `userRole === 'partner'`, alerts `"Food Partners cannot place customer orders!"` and aborts.
   - **Guard 3 — Empty Cart**: If `cartItems.length === 0`, alerts `"Your cart is empty!"` and aborts.
   - **Order Submission**: Sends `POST /api/orders` with `{ items: cartItems, totalAmount: cartTotal }`.
   - **Backend (`order.routes.js` -> `authUserMiddleware` -> `order.controller.js`)**:
     - Verifies token and attaches `req.user`.
     - Maps each item `{ foodId, quantity, price }` into `{ food, quantity, price }`.
     - Saves `Order` document (`user: req.user._id`, `items`, `totalAmount`, `status: 'Pending'`).
     - Returns `201 { message: "Order placed successfully!", order }`.
   - Frontend alerts `"Order placed successfully!"`, calls `clearCart()` (emptying state and `localStorage`), and closes the cart drawer.

---

## 9. Notable Edge-Case Flows in Current Codebase

These behaviors arise directly from the current implementation:
- **Guest Visiting `/` or `/store/:partnerId`**: Because `GET /api/food` is protected by `authUserMiddleware`, an unauthenticated visitor receives `400` from `/api/food`, and `Home.jsx` catches the error silently and renders `"No food reels yet"`.
- **Cross-Domain Production Auth Behavior**: Because `registerUSer`, `LoginUser`, `registerFoodPartner`, and `loginFoodPartner` currently set cookies with `sameSite: 'strict'` (while `getMe` only reads `req.cookies.token`, and `UserLogin`/`UserRegister` do not write `token` to `localStorage`), cross-origin requests between Vercel and Render can fail session hydration or API auth depending on browser third-party/SameSite cookie enforcement.
- **Partner Logout LocalStorage**: Clicking **Logout** as a partner resets `AuthContext` and calls `/api/auth/food-Partner/logout`, but does not remove `token` or `userType` from `localStorage`, so `api.js` will continue sending the stored `Bearer` token until overwritten or manually cleared.
