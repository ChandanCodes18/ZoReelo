# Zoreelo — System & Architecture Design

## 1. Overview

**Zoreelo** is a full-stack, short-form video food discovery and ordering web application. Food partners upload short vertical dish videos ("food reels") with pricing and descriptions, while customers browse an auto-playing reel feed, explore restaurant storefronts, manage a shopping cart, and place food orders.

The repository is organized as a decoupled client–server monorepo:
- **`Frontend/`**: A React + Vite Single Page Application (SPA) deployed on Vercel.
- **`Backend/`**: A Node.js + Express REST API server deployed on Render, backed by MongoDB (via Mongoose) for structured data and ImageKit for cloud video hosting/CDN delivery.
- **`Videos/`**: Local sample `.mp4` assets (`biryani.mp4`, `fried rice.mp4`, `panner tikka.mp4`, `pasta.mp4`, `soup.mp4`), excluded from version control via `.gitignore`.

---

## 2. High-Level Architecture

```mermaid
flowchart LR
    User["User / Partner Browser"]
    Vercel["Frontend SPA (React + Vite on Vercel)"]
    Render["Backend REST API (Express 5 on Render)"]
    Mongo["MongoDB (Mongoose ODM)"]
    ImageKit["ImageKit CDN (Video Storage)"]

    User -->|"HTTPS / SPA Routes"| Vercel
    Vercel -->|"Axios REST + Bearer / Cookies"| Render
    Render -->|"Read / Write Docs"| Mongo
    Render -->|"Upload Video Buffer"| ImageKit
    ImageKit -->|"Stream MP4 Video URL"| User
```

### Architectural Characteristics
- **Decoupled SPA + REST API**: The frontend communicates exclusively with `/api/auth`, `/api/food`, and `/api/orders` JSON/multipart endpoints over HTTPS.
- **Direct Media Streaming**: Uploaded videos are pushed from the backend to ImageKit, and MongoDB stores only the resulting CDN URL string (`Food.Video`). The React client streams videos directly from ImageKit using HTML5 `<video>` tags.
- **Stateless JWT Authentication**: Authentication tokens are signed with `JWT_SECRET` (7-day expiry) carrying `{ id, role }`. The backend supports reading tokens from `httpOnly` cookies (`req.cookies.token`) and `Authorization: Bearer <token>` headers (in auth middlewares).

---

## 3. Repository Structure

```text
Zoreelo/
├── .gitignore
├── package.json                        # Root-level residual auth deps (bcrypt, cookie-parser, jsonwebtoken)
├── Videos/                             # Local sample food reel MP4s (git-ignored)
├── Backend/
│   ├── package.json                    # Backend scripts & dependencies
│   ├── server.js                       # App bootstrap, DB connection, HTTP listener
│   └── src/
│       ├── app.js                      # Express app, CORS, proxy trust, body/cookie parsers, route mounting
│       ├── db/
│       │   └── db.js                   # Mongoose connection helper (MONGO_URL)
│       ├── models/
│       │   ├── user.model.js           # Customer schema
│       │   ├── partner.model.js        # Restaurant / Food Partner schema
│       │   ├── food.model.js           # Food reel item schema (references Partner)
│       │   └── order.model.js          # Customer order schema (references User & Food)
│       ├── Routes/
│       │   ├── auth.routes.js          # /api/auth endpoints
│       │   ├── food.routes.js          # /api/food endpoints + Multer upload middleware
│       │   └── order.routes.js         # /api/orders endpoints
│       ├── controller/
│       │   ├── auth.controller.js      # Register, login, logout, /me handlers
│       │   ├── food.controller.js      # Create food reel & fetch food items
│       │   └── order.controller.js     # Order creation handler
│       ├── middlewares/
│       │   └── auth.middleware.js      # authFoodPartnerMiddleware & authUserMiddleware
│       └── services/
│           └── storage.services.js     # ImageKit SDK upload wrapper
└── Frontend/
    ├── index.html                      # Entry HTML + Font Awesome 6.5.1 CDN
    ├── package.json                    # Frontend scripts & dependencies
    ├── vite.config.js                  # Vite + React plugin configuration
    ├── vercel.json                     # SPA rewrite rule (/(.*) -> /index.html)
    ├── eslint.config.js                # ESLint flat config
    └── src/
        ├── main.jsx                    # React DOM root mount
        ├── App.jsx                     # Context providers (AuthProvider, CartProvider) + Approutes
        ├── App.css                     # Base CSS reset
        ├── api.js                      # Centralized Axios instance + Bearer token interceptor
        ├── context/
        │   ├── AuthContext.jsx         # Auth state, /api/auth/me check, loginUser, logout
        │   └── CartContext.jsx         # Persistent cart state (localStorage) & totals
        ├── routes/
        │   └── Approutes.jsx           # React Router route definitions & CartDrawer mount
        ├── components/
        │   ├── ProtectedRoute.jsx      # Role-based route guard
        │   └── CartDrawer.jsx          # Floating cart button, slide-out drawer, checkout
        ├── pages/
        │   ├── auth/
        │   │   ├── UserRegister.jsx    # Customer signup page
        │   │   ├── UserLogin.jsx       # Customer login page
        │   │   ├── PartnerRegister.jsx # Food partner signup page
        │   │   └── PartnerLogin.jsx    # Food partner login page
        │   └── general/
        │       ├── Home.jsx            # Vertical scroll-snap food reels feed
        │       ├── PartnerStore.jsx    # Partner storefront & dish grid
        │       └── CreateFood.jsx      # Partner video reel upload form
        └── styles/
            ├── Auth.css                # Glassmorphic auth & split partner auth styles
            ├── Home.css                # Reels feed, store page, cart drawer, upload form styles
            └── UserAuth.css            # Empty stylesheet file
```

---

## 4. Tech Stack by Feature

| Feature | Technology / Library | Purpose & Implementation Details |
| :--- | :--- | :--- |
| **Frontend Framework** | React `19.2.0`, React DOM `19.2.0` | Component-based UI and declarative state rendering (`Frontend/src/`). |
| **Build Tool & Dev Server** | Vite `7.2.4`, `@vitejs/plugin-react` `5.1.1` | Fast HMR in development and production bundle generation (`dist/`). |
| **Client-Side Routing** | `react-router-dom` `7.12.0` | Declarative SPA routing (`BrowserRouter`), route params (`:partnerId`), navigation state (`selectedFoodId`), and `Navigate` redirects. |
| **HTTP Client** | `axios` `1.15.0` | Centralized `api` instance in `Frontend/src/api.js` with `VITE_API_URL`, `withCredentials: true`, and `Authorization` header interceptor. |
| **Global State Management** | React Context API + `localStorage` | `AuthContext` for session state; `CartContext` for persistent cart (`zoreelo-cart`). |
| **Vertical Reels Feed** | CSS Scroll Snap + `IntersectionObserver` + HTML5 `<video>` | Mandatory vertical snapping (`scroll-snap-type: y mandatory`) and auto-play/pause when >= 75% of a reel is visible. |
| **Styling & Icons** | Vanilla CSS + Font Awesome `6.5.1` (CDN) | Responsive dark-themed UI (`Home.css`, `Auth.css`) and icons (`fa-utensils`, `fa-bag-shopping`). |
| **Backend Runtime & Web Framework** | Node.js + Express `5.2.1` | REST API server, middleware pipeline, and route dispatch (`Backend/server.js`, `Backend/src/app.js`). |
| **Database & ODM** | MongoDB + Mongoose `9.0.2` | Document persistence and relational population (`User`, `Partner`, `Food`, `Order`). |
| **Authentication & Security** | `jsonwebtoken` `9.0.3`, `bcrypt` `6.0.0`, `cookie-parser` `1.4.7`, `cors` `2.8.6` | 10-round bcrypt password hashing, 7-day JWT signing/verification, cookie parsing, and origin-restricted CORS with credentials. |
| **File Upload & Media Storage** | `multer` `2.0.2`, `imagekit` `6.0.0`, `uuid` `13.0.0` | In-memory `multipart/form-data` parsing (`multer.memoryStorage()`), UUID filenames, and ImageKit cloud video upload. |
| **Config & Hosting** | `dotenv` `17.2.3`, Vercel (`vercel.json`), Render | Environment-based configuration, Vercel SPA rewrites, and Render proxy trust (`trust proxy = 1`). |

*(Note: `Frontend/package.json` also lists `cors` `2.8.6` as a dependency, though it is unused in frontend code; root `package.json` also contains `bcrypt`, `cookie-parser`, and `jsonwebtoken`.)*

---

## 5. Backend Components

### 5.1 Server & Middleware Pipeline
- **`Backend/server.js`**: Loads `dotenv`, executes `ConnectDB()`, and binds Express on `0.0.0.0` using `process.env.PORT || 3000`.
- **`Backend/src/app.js`**:
  1. **CORS**: Allows `http://localhost:5173`, `http://127.0.0.1:5173`, and `process.env.FRONTEND_URL` (if defined) with `credentials: true`.
  2. **Proxy Trust**: Sets `app.set('trust proxy', 1)` when `NODE_ENV === 'production'`.
  3. **Parsers**: Registers `cookieParser()`, `express.json()`, and `express.urlencoded({ extended: true })`.
  4. **Routes**: Mounts `/api/auth`, `/api/food`, and `/api/orders`, plus a `GET /` health endpoint returning `'Server started'`.

### 5.2 Database Schema Design (`Backend/src/models/`)

```mermaid
erDiagram
    USER ||--o{ ORDER : places
    PARTNER ||--o{ FOOD : uploads
    FOOD ||--o{ ORDER_ITEM : referenced_in
    ORDER ||--|{ ORDER_ITEM : contains

    USER {
        ObjectId _id
        string Fullname
        string Email UK
        number Phone UK
        string Password
        date createdAt
        date updatedAt
    }

    PARTNER {
        ObjectId _id
        string Email
        string Password
        string restaurantName
        string OwnerName
        number Phone
        string Address
        string CuisineType
        date createdAt
        date updatedAt
    }

    FOOD {
        ObjectId _id
        string Name
        string Video
        string description
        number price
        ObjectId foodPartner FK
    }

    ORDER {
        ObjectId _id
        ObjectId user FK
        array items
        number totalAmount
        string status
        date createdAt
        date updatedAt
    }
```

- **`User` (`user.model.js`)**: `Fullname` (required), `Email` (required, unique), `Phone` (Number, required, unique), `Password` (String), `timestamps: true`.
- **`Partner` (`partner.model.js`)**: `Email`, `Password`, `restaurantName`, `OwnerName`, `Phone` (Number), `Address`, `CuisineType` (all required), `timestamps: true`.
- **`Food` (`food.model.js`)**: `Name` (required), `Video` (required CDN URL), `description` (optional), `price` (Number, required), `foodPartner` (`ObjectId` ref `'Partner'`).
- **`Order` (`order.model.js`)**: `user` (`ObjectId` ref `'User'`, required), `items` (`[{ food: ObjectId ref 'Food', quantity: Number (min 1), price: Number }]`), `totalAmount` (Number, required), `status` (`enum: ['Pending', 'Confirmed', 'Delivered']`, default `'Pending'`), `timestamps: true`.

### 5.3 API Endpoints

| Route | Method | Auth Middleware | Controller | Description |
| :--- | :--- | :--- | :--- | :--- |
| `/` | `GET` | None | Inline (`app.js`) | Health check (`"Server started"`). |
| `/api/auth/me` | `GET` | None (reads `req.cookies.token`) | `getMe` | Returns `{ user, role }` (excluding `Password`) or `{ user: null, role: null }`. |
| `/api/auth/user/register` | `POST` | None | `registerUSer` | Registers customer, sets `token` cookie, returns `201` + `user`. |
| `/api/auth/user/login` | `POST` | None | `LoginUser` | Authenticates customer, sets `token` cookie, returns `200` + `user`. |
| `/api/auth/user/logout` | `GET` | None | `LogoutUser` | Clears `token` cookie with `cookieOptions`, returns `200`. |
| `/api/auth/food-Partner/register` | `POST` | None | `registerFoodPartner` | Registers partner, sets `token` cookie, returns `201` + `token` + `FoodPartner`. |
| `/api/auth/food-Partner/login` | `POST` | None | `loginFoodPartner` | Authenticates partner, sets `token` cookie, returns `200` + `token` + `FoodPartner`. |
| `/api/auth/food-Partner/logout` | `GET` | None | `logoutFoodPartner` | Clears `token` cookie (`res.clearCookie("token")`), returns `200`. |
| `/api/food` | `POST` | `authFoodPartnerMiddleware` | `createFood` | Parses `Video` via Multer memory storage, uploads to ImageKit, saves `Food` doc. |
| `/api/food` | `GET` | `authUserMiddleware` | `getFoodItems` | Fetches all `Food` docs (or filtered by `?partnerId=`), populated with `foodPartner`. |
| `/api/orders` | `POST` | `authUserMiddleware` | `createOrder` | Validates non-empty `items` and creates an `Order` document for `req.user._id`. |

### 5.4 Auth Middlewares & Storage Service
- **`auth.middleware.js`**:
  - `authFoodPartnerMiddleware`: Checks `req.cookies.token || req.headers.authorization?.split(' ')[1]`. Returns `401` if absent or invalid JWT; attaches `req.foodPartner` from `Partner`.
  - `authUserMiddleware`: Checks `req.cookies.token || req.headers.authorization?.split(' ')[1]`. Returns `400` if absent, `401` if invalid JWT; attaches `req.user` from `User`.
- **`storage.services.js`**: Initializes `ImageKit` client with env keys and exports `uploadFile(file, filename)` returning `result.url`.

---

## 6. Frontend Components

### 6.1 Application Shell & Contexts
- **`App.jsx`**: Wraps `<Approutes />` inside `<AuthProvider>` and `<CartProvider>`.
- **`api.js`**: Creates an Axios client (`VITE_API_URL || 'http://localhost:3000'`, `withCredentials: true`) with a request interceptor attaching `Authorization: Bearer <token>` from `localStorage`.
- **`AuthContext.jsx`**:
  - Stores `currentUser`, `userRole` (`'user'` | `'partner'` | `null`), and `loading`.
  - Runs `checkAuthStatus()` (`GET /api/auth/me`) on initial mount.
  - Exposes `loginUser(user, role)` and `logout()`.
- **`CartContext.jsx`**:
  - Hydrates `cartItems` from `localStorage` (`zoreelo-cart`) and persists every update.
  - Provides `addToCart`, `increaseQuantity`, `decreaseQuantity`, `removeFromCart`, `clearCart`, `isCartOpen`, `setIsCartOpen`, plus memoized `cartCount` and `cartTotal`.

### 6.2 Routing & Access Control (`Approutes.jsx` & `ProtectedRoute.jsx`)
- `<CartDrawer />` sits inside `<Router>` above `<Routes>` so the cart persists across page transitions, while self-hiding on routes other than `/` and `/store/:partnerId`.
- **Public Routes**: `/`, `/user/register`, `/user/login`, `/food-partner/register`, `/food-partner/login`, `/store/:partnerId`.
- **Protected Route**: `/create-food` wrapped in `<ProtectedRoute allowedRole="partner">`:
  - Renders `"Checking credentials..."` while `AuthContext` is loading.
  - Redirects unauthenticated visitors to `/food-partner/login`.
  - Redirects logged-in non-partners (`userRole !== 'partner'`) to `/`.

### 6.3 Pages & UI Modules
- **`Home.jsx`**: Full-viewport vertical reel feed (`reels-feed`) with top navigation bar (`Brand`, status indicator, conditional `Login` / `Upload Reel` / `Hi, <name>` / `Logout`), `IntersectionObserver` video playback control, partner metadata normalization (`normalizePartner`), `Add to Cart`, and `Visit Store` navigation.
- **`PartnerStore.jsx`**: Fetches partner-specific items via `/api/food?partnerId=${partnerId}`, displays partner header and stats (`Total Food Items` + static `"20K"` `Customers Served`), renders a 3-column video thumbnail grid (`${food.Video}#t=0.1`), supports `Add to Cart`, and links dishes back to `/` with `state.selectedFoodId`.
- **`CreateFood.jsx`**: Partner upload form (`Name`, `Description`, `Price`, `Video`) submitting `FormData` (`multipart/form-data`) to `POST /api/food`.
- **`CartDrawer.jsx`**: Floating action button (`.cart-fab`) with badge count and slide-over drawer with quantity controls and `Checkout Now` (`POST /api/orders`).
- **Auth Pages (`UserLogin.jsx`, `UserRegister.jsx`, `PartnerLogin.jsx`, `PartnerRegister.jsx`)**: Form views styled via `Auth.css` (single glassmorphic card for users; two-column split layout for `.partner-auth`).

---

## 7. Environment Variables & Deployment Configuration

### Backend Environment Variables (`Backend/.env`)
- `PORT`: Server listening port (defaults to `3000`).
- `MONGO_URL`: MongoDB connection string.
- `JWT_SECRET`: Secret key for signing/verifying JWTs.
- `NODE_ENV`: Set to `'production'` on Render to enable `trust proxy` and `secure` cookie flags.
- `FRONTEND_URL`: Production Vercel origin allowed by Express CORS.
- `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT`: ImageKit SDK credentials.

### Frontend Environment & Hosting (`Frontend/`)
- `VITE_API_URL`: Build-time Vite env variable pointing Axios to the production Render API URL (falls back to `http://localhost:3000`).
- **`Frontend/vercel.json`**: Rewrites all paths (`/(.*)`) to `/index.html` so direct URL navigation and browser refreshes on React Router paths (`/user/login`, `/create-food`, `/store/:partnerId`) do not return HTTP 404 from Vercel.
