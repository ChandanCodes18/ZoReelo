# Zoreelo — Architecture Decisions, Trade-offs & Retrospectives

This document records the technical and design decisions observed across the **Zoreelo** codebase, why specific technologies were selected over alternatives, what trade-offs those choices introduced, and what architectural improvements would strengthen the system.

---

## 1. Vertical Reels Feed: CSS Scroll Snap + `IntersectionObserver` + Native `<video>`

### Decision Taken
In `Frontend/src/pages/general/Home.jsx` and `Frontend/src/styles/Home.css`, the core discovery feed uses:
- Native HTML5 `<video>` tags (`muted`, `loop`, `playsInline`, `preload`).
- CSS Scroll Snap (`scroll-snap-type: y mandatory`, `scroll-snap-align: start`, `scroll-snap-stop: always`).
- Browser `IntersectionObserver` (`threshold: [0.75]`) to track `activeIndex` and programmatically call `.play()` / `.pause()`.

### Alternatives Ignored
- **Carousel / Swipe Libraries** (e.g., `Swiper.js`, `react-slick`, `framer-motion` drag gestures).
- **Heavy Video Players & Adaptive Streaming** (e.g., `Video.js`, `Plyr`, `HLS.js` / DASH).

### Strengths & Reasons Accepted
- **Zero dependency bloat**: No third-party player or gesture library added to the frontend bundle.
- **Hardware-accelerated native scrolling**: CSS Scroll Snap delegates momentum, touch gestures, and snap physics directly to the browser compositor.
- **Mobile compatibility**: `muted` + `playsInline` satisfies browser autoplay policies on mobile Safari/Chrome without custom player wrappers.

### Trade-offs & What Would Make It Better
- **Trade-off**: Serving raw `.mp4` files from ImageKit means the browser buffers full progressive video files rather than adaptive bitrate chunks (HLS `.m3u8`), which wastes bandwidth on slow mobile networks.
- **Trade-off**: `PartnerStore.jsx` renders `${food.Video}#t=0.1` inside `<video preload="metadata">` for every dish card in the grid, forcing multiple video metadata fetches instead of lightweight static image posters.
- **Improvement**: Request ImageKit video thumbnail URLs (poster images) for `PartnerStore` cards and optionally HLS adaptive streams for the reels feed, plus add mute/unmute toggle and play/pause tap controls on `Home.jsx`.

---

## 2. Media Upload Pipeline: `multer.memoryStorage()` + ImageKit

### Decision Taken
In `Backend/src/Routes/food.routes.js`, `food.controller.js`, and `storage.services.js`:
- `multer` is configured with `multer.memoryStorage()`.
- Uploaded video buffers (`req.file.buffer`) are assigned a `uuid()` filename and streamed synchronously to **ImageKit** via `imagekit.upload(...)`.
- MongoDB stores only the returned CDN URL string (`Food.Video`).

### Alternatives Ignored
- **Local Disk Storage (`multer.diskStorage`)**: Saving videos to an `/uploads` folder on the API server.
- **MongoDB GridFS**: Storing video chunks directly inside MongoDB.
- **AWS S3 + CloudFront**: Managing buckets, IAM roles, and CDN distributions manually.

### Strengths & Reasons Accepted
- **Cloud-host compatibility**: Platforms like Render use ephemeral filesystems that wipe local uploads on every deploy or restart; ImageKit provides persistent storage + global CDN delivery immediately.
- **Clean database**: Keeping binary media out of MongoDB prevents database bloat and expensive I/O during `Food.find()` queries.
- **Minimal DevOps**: ImageKit requires only 3 environment variables (`IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT`) compared to setting up S3 + CloudFront.

### Trade-offs & What Would Make It Better
- **Trade-off (RAM Exhaustion Risk)**: `multer.memoryStorage()` buffers the entire uploaded video in Node.js heap memory before uploading to ImageKit. On memory-constrained hosts (e.g., Render free tier 512 MB RAM), concurrent or large video uploads can crash the Node process with Out-Of-Memory (OOM) errors.
- **Trade-off (No Upload Guardrails)**: `multer` has no `limits.fileSize` or `fileFilter` rejecting non-video MIME types, and `createFood` lacks a `try/catch` wrapper around `storageServices.uploadFile` (an ImageKit failure causes an unhandled promise rejection in Express).
- **Improvement**: Use **ImageKit client-side direct uploads** (backend generates short-lived auth signatures via `imagekit.getAuthenticationParameters()`, browser uploads the video straight to ImageKit, and only the resulting URL is `POST`ed to `/api/food`). At minimum, add Multer file size/MIME limits and `try/catch` error handling in `createFood`.

---

## 3. Database Choice & Schema Design: MongoDB + Mongoose

### Decision Taken
`Backend/src/db/db.js` and `Backend/src/models/` use **MongoDB** with **Mongoose 9** defining 4 collections: `User`, `Partner`, `Food`, and `Order`. Relationships use `ObjectId` references (`Food.foodPartner -> Partner`, `Order.user -> User`, `Order.items[].food -> Food`) hydrated via `.populate("foodPartner")`.

### Alternatives Ignored
- **Relational SQL Database (PostgreSQL + Prisma / Sequelize)**.
- **Embedded Subdocuments** (e.g., embedding `foods[]` directly inside `Partner`).

### Strengths & Reasons Accepted
- **Fast iteration**: Mongoose schemas map naturally to Express JSON payloads and JavaScript objects.
- **Normalized `Food` collection**: Keeping `Food` separate from `Partner` allows `GET /api/food` to query and paginate/filter the global reels feed directly without unwinding nested partner arrays, while still supporting `?partnerId=` filtering for `PartnerStore`.

### Trade-offs & What Would Make It Better
- **Trade-off (Client-Trusted Order Pricing)**: `OrderModel` stores `price` per item and `totalAmount`, and `order.controller.js` saves `req.body.totalAmount` and `item.price` directly without querying `FoodModel` on the server. A malicious client could submit `totalAmount: 1` for expensive items.
- **Trade-off (Schema Inconsistencies)**:
  - `UserSchema` marks `Email` and `Phone` as `unique: true`, whereas `PartnerSchema` omits `unique: true` on `Email` (relying solely on a non-atomic `findOne` check in `registerFoodPartner`).
  - Field casing mixes `PascalCase` (`Name`, `Video`, `Email`, `Fullname`, `OwnerName`) and `camelCase` (`description`, `price`, `restaurantName`, `foodPartner`), forcing defensive fallback code across `auth.controller.js` (`Email || email`), `food.controller.js` (`Price || price`), and `Home.jsx` (`normalizePartner`).
- **Trade-off (Incomplete Order Visibility)**: `Order` references `User` and `Food`, but there are no `GET /api/orders` endpoints for customers to view past orders or for partners to view/update incoming orders (`Pending` -> `Confirmed` -> `Delivered`).
- **Improvement**: Compute `price` and `totalAmount` strictly server-side from `FoodModel` inside `createOrder`, enforce consistent `camelCase` field naming with Zod/Joi validation, add `unique: true` + indexes on `Partner.Email` and `Food.foodPartner`, and add `partner` references or order-query endpoints.

---

## 4. Authentication & Cross-Origin Session Architecture

### Decision Taken
Authentication in `auth.controller.js`, `auth.middleware.js`, `api.js`, and `AuthContext.jsx` uses **stateless JWTs** (`7d` expiry, containing `{ id, role }`) signed with `JWT_SECRET`, combined with **dual-channel transport**:
1. Cookies (`res.cookie('token', ...)` + `cookie-parser` + `withCredentials: true`).
2. `Authorization: Bearer <token>` header via `localStorage` and Axios request interceptor (`Frontend/src/api.js`), partially adopted in `PartnerLogin`, `PartnerRegister`, and `auth.middleware.js`.

### Alternatives Ignored
- **Server-Side Sessions (`express-session` + Redis store)**.
- **Managed Auth Providers (Clerk, Auth0, Firebase Auth, Supabase Auth)**.
- **Same-Origin Reverse Proxy** (proxying `/api/*` through Vercel or hosting frontend & backend on the same root domain, e.g., `app.zoreelo.com` & `api.zoreelo.com`).

### Strengths & Reasons Accepted
- **Zero external session store**: Stateless JWTs eliminate the cost and operational overhead of running Redis on top of MongoDB.
- **Full control over dual user types**: Custom auth lets `User` and `Partner` live in separate collections with completely different profile fields (`restaurantName`, `CuisineType`, `Address` vs. `Fullname`) while sharing one JWT verification pattern.

### Trade-offs & Current Implementation Friction
This area carries the sharpest trade-offs in the current codebase:
1. **Cross-Origin Cookie Blocking (Vercel <-> Render)**: Hosting the SPA on `*.vercel.app` and the API on `*.onrender.com` makes auth cookies **third-party cookies**. Modern browsers increasingly block third-party cookies by default.
2. **Cookie Option Contradiction in `auth.controller.js`**: Although `cookieOptions` is defined at the top of `auth.controller.js` with `sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax'` (and used in `LogoutUser`), all four login/register handlers (`registerUSer`, `LoginUser`, `registerFoodPartner`, `loginFoodPartner`) currently hardcode `sameSite: 'strict'`. A `Strict` cookie is never sent on cross-site Vercel -> Render requests, and `logoutFoodPartner` calls `res.clearCookie("token")` without matching options.
3. **Split `Bearer` vs. Cookie Adoption**:
   - `api.js` attaches `Authorization: Bearer <token>` from `localStorage`.
   - `PartnerLogin.jsx` & `PartnerRegister.jsx` save `token` to `localStorage` and receive `token` in JSON; `UserLogin.jsx` & `UserRegister.jsx` do **not** save `token` to `localStorage`, and `registerUSer` / `LoginUser` do **not** return `token` in JSON.
   - `getMe` (`/api/auth/me`) checks **only** `req.cookies.token`, ignoring the `Authorization` header—so page refreshes (`AuthContext` mount check) cannot hydrate state from a `Bearer` token alone.
   - `AuthContext.logout()` does not clear `localStorage` (`token`, `userType`), leaving stale tokens in `localStorage`.
4. **Role & Null-Entity Safety in Middlewares**: `authFoodPartnerMiddleware` and `authUserMiddleware` do not verify `decoded.role` or check `if (!foodPartner)` / `if (!user)` after `findById(decoded.id)`. If a `User` token is sent to a partner route, `req.foodPartner` becomes `null` and `createFood` crashes accessing `req.foodPartner._id`. Likewise, `GET /api/food` uses `authUserMiddleware`, blocking unauthenticated guests from seeing reels (`400`) while allowing partners through with `req.user = null`.
5. **Security Trade-off (`localStorage` vs `httpOnly` cookie)**: Storing JWTs in `localStorage` solves cross-domain blocking but exposes the token to JavaScript (XSS risk), whereas `httpOnly` cookies protect against XSS but fail across separate public suffixes (`vercel.app` vs `onrender.com`).

### What Would Make It Better
- **Option A (Best Security)**: Proxy `/api/*` through Vercel (`vercel.json` destination rewrite to Render) or put frontend and backend under subdomains of a custom domain so cookies become **first-party** (`httpOnly: true`, `sameSite: 'lax'`, `secure: true`), eliminating `localStorage` token storage entirely.
- **Option B (Simplest for Cross-Domain Free Hosting)**: Standardize cleanly on `Authorization: Bearer <token>`: return `token` on user register/login, store/clear it consistently in `AuthContext`, and check `req.headers.authorization` inside `getMe` alongside `req.cookies.token`.
- **Route Access Cleanup**: Make `GET /api/food` **public** so new visitors immediately see food reels on `/` (converting guests to signups at checkout), and explicitly enforce `decoded.role` + non-null DB lookup inside both auth middlewares.

---

## 5. Client State Management: React Context API + `localStorage`

### Decision Taken
`Frontend/src/context/AuthContext.jsx` and `CartContext.jsx` manage global auth and cart state using React Context (`useState`, `useEffect`, `useMemo`) backed by `localStorage` (`zoreelo-cart`).

### Alternatives Ignored
- **Redux Toolkit / Zustand / Jotai**.
- **TanStack Query (React Query)** for server-state caching (`/api/food`, `/api/auth/me`).
- **Database-persisted Cart** (`Cart` collection in MongoDB).

### Strengths & Reasons Accepted
- **Zero extra libraries**: Built directly into React 19 without adding external state-management dependencies to the bundle.
- **Frictionless cart UX**: Guests and users can build a cart before logging in, and items survive page refreshes via `localStorage`.

### Trade-offs & What Would Make It Better
- **Trade-off**: All consumers of `useCart()` (including `Home.jsx`, `PartnerStore.jsx`, and `CartDrawer.jsx`) re-render whenever `cartItems` or `isCartOpen` changes.
- **Trade-off**: `CartContext` allows adding dishes from multiple different restaurants into a single cart/order without warning or splitting orders per `partnerId`, which complicates restaurant fulfillment.
- **Trade-off**: No server-state caching means navigating from `/` to `/store/:partnerId` and back to `/` re-fetches `GET /api/food` every time.
- **Improvement**: Adopt **TanStack Query** for `/api/food` caching (instant back-navigation from `PartnerStore` to `Home`), and enforce single-restaurant cart rules or split multi-partner checkout orders cleanly.

---

## 6. Styling & Frontend Tooling: Vanilla CSS + Vite + Vercel

### Decision Taken
- **Vanilla CSS** (`Auth.css`, `Home.css`, `App.css`) with custom glassmorphism, CSS variables/gradients, and responsive media queries (`980px`, `860px`, `720px`, `560px`, `520px`).
- **Vite SPA** deployed to **Vercel** with `vercel.json` catch-all rewrite (`/(.*) -> /index.html`).

### Alternatives Ignored
- **Tailwind CSS / UI Component Libraries (MUI, Chakra, shadcn/ui)**.
- **Next.js (SSR / Full-Stack)**.

### Strengths & Reasons Accepted
- **Custom visual identity**: Full control over full-bleed reel gradients (`.reel-shade`), backdrop blurs, and editorial typography without fighting framework overrides.
- **Fast static edge delivery**: Pure Vite static assets deploy cleanly on Vercel's CDN.

### Trade-offs & What Would Make It Better
- **Trade-off (CSS Maintenance & Dead Code)**: Without scoped CSS Modules or Tailwind, global class collisions are possible (`App.css` vs `Auth.css` both define `*` and `body` resets), `UserAuth.css` is an unused empty file, and legacy unused classes (`.store-tabs`, `.store-tab`, `.store-food-list`, `.store-food-item`) remain in `Home.css`.
- **Trade-off (Dependency Hygiene)**: `Frontend/package.json` includes `cors` (a Node backend package) and root `package.json` duplicates backend auth packages (`bcrypt`, `cookie-parser`, `jsonwebtoken`), risking confusion during installs.
- **Trade-off (Hardcoded UI Data)**: `PartnerStore.jsx` hardcodes `Customers Served` as `"20K"` instead of deriving metrics from `OrderModel`.
- **Improvement**: Remove unused CSS/packages, migrate styles to CSS Modules or Tailwind for scoped safety, and drive store stats from real MongoDB aggregations.

---

## 7. Summary of Highest-Impact Improvements

If evolving Zoreelo toward production readiness, the codebase points to five highest-leverage upgrades:
1. **Unify Auth Transport & Fix Cross-Origin Cookies**: Align `auth.controller.js` (`sameSite: 'none'` vs `Bearer` token), `getMe`, `UserLogin`/`UserRegister`, and `logout` so customer and partner auth behave identically in production.
2. **Make `GET /api/food` Public + Harden Middlewares**: Let visitors watch reels immediately on `/` without hitting `400`, and enforce role checks + null-record checks in `auth.middleware.js`.
3. **Server-Side Order Price Calculation & Order Endpoints**: Calculate `totalAmount` from `FoodModel` on the server in `createOrder` and add order history/status management for users and partners.
4. **Harden Video Uploads**: Add Multer file size/MIME restrictions + `try/catch` in `createFood`, or move to ImageKit client-side signed uploads to protect backend RAM.
5. **Normalize Naming & Add Request Validation**: Standardize on `camelCase` across models, controllers, and React forms, backed by schema validation (e.g., Zod) and centralized Express error middleware.
