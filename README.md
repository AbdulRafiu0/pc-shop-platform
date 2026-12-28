
PC Shop Platform

A full-stack e-commerce web application and mobile admin companion built for custom PC hardware stores, featuring an interactive Custom PC Builder, multi-bank checkout, and an admin management dashboard.

✨ Key Features


🛒 Customer Storefront (Web)

• Custom PC Builder: Step-by-step component configurator (CPU, GPU, Motherboard, RAM, Storage, PSU, Case, Cooling) with real-time compatibility checks and total price calculation.
• Hardware Catalog & Search: Filterable product listings across PC components, peripherals, and pre-built systems.
• Flexible Multi-Bank Checkout: Dynamic bank account dropdown selector for direct bank transfers alongside standard checkout flows, complete with order summary and receipt upload/reference tracking.
• Responsive Mobile-First Layout: Clean, responsive interface built with Tailwind CSS for seamless browsing on desktop and mobile devices.

🛠️ Admin Dashboard (Web & Mobile App)

• Inventory & Product Management: Add, edit, and organize PC parts, specifications, pricing, and stock status.
• Order & Payment Verification: Review incoming customer builds, verify bank transfer details, and update order fulfillment statuses.
• Store & Bank Settings: Manage active bank accounts displayed in the customer checkout dropdown and configure store-wide settings.

🧰 Tech Stack

• Frontend Framework: Next.js 14 (App Router), React, TypeScript
• Styling: Tailwind CSS
• Mobile Admin App: React Native / Expo (if included in workspace)
• Database & Backend: Cloudflare D1 (SQLite) / Next.js API Routes
• Deployment: Cloudflare Pages / Vercel

🚀 Getting Started


Prerequisites

• Node.js (v18 or newer)
• npm, yarn, or pnpm

1. Clone the Repository

bash
git clone https://github.com
cd pc-shop-platform
Use code with caution.

2. Install Dependencies

bash
npm install
Use code with caution.

3. Configure Environment Variables

Create a .env.local file in the root directory and add your database and authentication keys:
env
# Database / Cloudflare D1 Configuration
DATABASE_URL="your_database_url_or_d1_binding"

# Authentication & Admin Access
NEXTAUTH_SECRET="your_secret_key"
NEXTAUTH_URL="http://localhost:3000"
Use code with caution.

4. Initialize the Database

If you are using Cloudflare D1 / Wrangler locally, apply your schema migrations:
bash
npx wrangler d1 migrations apply pc-shop-db --local
Use code with caution.

5. Run the Development Server

bash
npm run dev
Use code with caution.
Open http://localhost:3000 in your browser to view the storefront and admin panel.

📁 Project Structure

Show Code
Download diagram SVG

🔒 Security Note

• Never commit .env or .env.local files containing API keys, database tokens, or admin credentials.
• Update default admin credentials and bank account details in the Admin Settings panel before deploying to production.

📄 License

This project is open-source and available under the MIT License.
