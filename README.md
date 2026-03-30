# Sui NFT Mint Frontend (Gas Station Sponsored)

Minimal React frontend for `mint_to_sender` with gas sponsorship.

## Contract setup used

- Package ID default: `0x9bbca3ac269144c4629c4f24c398d78b50b235bc45c0020c6de87e5255391ce3`
- Module default: `testnet_nft`
- Function: `mint_to_sender(name, description, url, ctx)`

## Environment variables

Create a `.env` file in the project root:

```bash
GAS_STATION_BASE_URL=https://opensignal.onrender.com
GAS_STATION_API_KEY=your_api_key_here
```

## Run locally

```bash
npm install
npm run dev
```

Then open the local URL printed by Vite, connect a Sui wallet, fill NFT fields, and click **Mint NFT (Sponsored)**.

## Included gas-station actions

- **Test Gas Station Auth** (`POST /v1/auth/validate`)
- **Test Sponsor Sign (dry payload)** (`POST /v1/sponsor/sign` with dry body)

## Build

```bash
npm run build
```
