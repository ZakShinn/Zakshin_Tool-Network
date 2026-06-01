# Zakshin Tool Network

Tool hỗ trợ kiểm tra network, chạy dạng Serverless API và tương thích Vercel.

## Tinh nang

- Phan giai domain/IP (`resolve`)
- Kiem tra website loi hay khong (`check-web`)
- Kiem tra domain co ho tro DNS over HTTPS (`check-doh`)
- Kiem tra domain co ho tro DNS over TLS (`check-dot`)
- Chay tong hop mot lan (`all`)

## Cac endpoint

Tat ca duoc goi qua:

`/api/network?action=...`

### 1) Phan giai IP

```bash
GET /api/network?action=resolve&target=google.com
```

### 2) Kiem tra website

```bash
GET /api/network?action=check-web&url=https://example.com
```

### 3) Kiem tra DoH

```bash
GET /api/network?action=check-doh&domain=cloudflare-dns.com
```

### 4) Kiem tra DoT

```bash
GET /api/network?action=check-dot&domain=1dot1dot1dot1.cloudflare-dns.com
```

### 5) Kiem tra tong hop

```bash
GET /api/network?action=all&target=example.com&url=https://example.com&domain=cloudflare-dns.com
```

## Chay local

```bash
npm i -g vercel
vercel dev
```

Sau do goi:

`http://localhost:3000/api/network?action=resolve&target=google.com`

## Deploy Vercel

```bash
vercel
```

Vercel se tu dong nhan thu muc `api/` la serverless functions.
