# Vantage Listing Import — Monday.com App

AI-powered listing agreement import for Vantage Real Estate Services. Upload a signed listing agreement PDF, review extracted property data, and create a listing on your Monday.com board with one click.

## Architecture

```
Browser (Monday.com iframe)
  └── React App (monday-sdk-js)
        ├── Claude API → Cloudflare Worker proxy (PDF extraction)
        └── Monday.com API → monday-sdk-js (item creation)
```

- **Frontend**: React + Vite, runs as a Monday.com board view
- **AI Extraction**: Claude API via Cloudflare Worker at `https://vantage-monday-proxy.john-c31.workers.dev`
- **Monday.com Integration**: `monday-sdk-js` handles auth and API calls natively inside the iframe
- **Target Board**: Vantage Properties (2) — Board ID `8638011577`

## Local Development

### Prerequisites

- Node.js 18+
- A Monday.com developer account
- `@mondaycom/apps-cli` installed globally: `npm i -g @mondaycom/apps-cli`

### Setup

```bash
# 1. Install dependencies
npm install

# 2. Initialize the Monday.com CLI (creates .mappsrc with your token)
mapps init -t YOUR_MONDAY_API_TOKEN -l

# 3. Start the dev server
npm run dev

# 4. In a separate terminal, create a tunnel
npm run tunnel
```

The tunnel command will output a URL like `https://abc123.apps-tunnel.monday.app`.

### Configure in Monday.com Developer Center

1. Go to [monday.com Developer Center](https://monday.com/developers/apps)
2. Create a new app (or open your existing one)
3. Add a **Board View** feature
4. Set the feature URL to your tunnel URL
5. Go to any board → click **Views** → add your app's board view
6. The app will load inside Monday.com's iframe

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite dev server on port 8301 |
| `npm run tunnel` | Create a Monday.com tunnel to port 8301 |
| `npm run start` | Run dev server + tunnel concurrently |
| `npm run build` | Production build to `build/` directory |

## How It Works

1. **Upload**: Broker drops a signed listing agreement PDF
2. **Extract**: Claude API reads the PDF and extracts all property fields (address, type, pricing, dates, owner info, etc.)
3. **Review**: Broker reviews and edits the pre-filled form
4. **Create**: One click creates a fully populated item on the Monday.com board

## Column Mapping

The app maps extracted fields to these Monday.com board columns:

| Board Column | Source Field | Type |
|-------------|-------------|------|
| Item Name | Street address | Title |
| Location | Full address | Text |
| Status | Default: On Market - Vantage | Dropdown |
| Property Type | Sale / Lease / Sale or Lease | Dropdown |
| Property Description | Category (Office, Industrial, etc.) | Dropdown |
| Lease Type | NNN, Gross, Modified Gross, etc. | Dropdown |
| Land Size (Acres) | Extracted from agreement | Text |
| Zoning | Extracted from agreement | Text |
| Taxes | Annual taxes | Text |
| Listing % | Year 1 commission rate | Text |
| VPM | Offering price / lease rate | Text |
| Listing Expiration Date | From agreement | Date |
| Date Listed | Agreement date | Date |
