# Bill barcodes

The "สแกนบาร์โค้ดใบแจ้งค่าไฟ" button on the bill form reads the barcodes on a
photo of an electricity bill and fills the form. Everything runs on the device:

* Decoder: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (ZXing-C++ in
  WebAssembly, MIT). The same code runs on iOS, Android and web.
* The `.wasm` file (~950 KB, ~415 KB gzip) is bundled with the app. The
  library's default of loading it from a CDN is overridden in
  `app/src/lib/bill-scan.ts`, so scanning works offline and the photo never
  leaves the phone.
* It is loaded with a dynamic import, only when someone scans.
* Images go through the same size guard as profile pictures
  (`lib/image-size.ts`) before decoding.

Parsing is in `app/src/lib/bill-barcode.ts` and is pure string handling.

## What the barcodes contain

Worked out from seven bills (PEA 2560–2569 BE, and one local concession
utility). Personal data (account numbers, names) is not used or stored; tests
use made-up account numbers.

### 1. Payment barcode (all utilities, Code 128)

The national bill-payment format:

```
| biller-ID(15) CR ref1 CR ref2 CR amount-in-satang
```

Printed under the bars with spaces, e.g. `|099400016550100 020012345678 660429 505703`
→ ฿5,057.03.

* ref1 is the customer/account number.
* ref2 is a date and differs by utility (PEA: due date minus 3 days, YYMMDD;
  the concession utility: due date, DDMMYYYY BE). It is not used.
* The last field is always the amount due in satang. **Used for the amount.**

### 2. PEA bill barcode (PEA only, Code 128, 34 digits)

```
office-letter(3) office(5) YY(2) MM(2) 07 invoice(12) kWh(6) check(2)
00414202          6604     07      000014246743 000920 45
```

* Office letter is its alphabet position (`004` → D, office D14202).
* `YYMM` is the billing month in Buddhist era (`6604` → April 2566 = 2023).
  On every sample the meter was read in this month.
* `kWh` is the billed units. **Used for kWh and the billing month.**
* `07` was constant across all samples.

### 3. Thai QR payment (EMVCo)

If a bill carries a payment QR with an amount (tag 54, CRC checked), that
amount is used when there is no payment barcode.

### Other codes

* PEA also prints a short barcode of ref1 + 2 check digits. It is ignored.
* The concession utility's second barcode holds a raw meter difference that is
  not the billed kWh, so only its amount is used.

## Filling the form

| Field | Source |
|---|---|
| Amount | payment barcode, else QR |
| kWh | PEA barcode |
| Period | PEA bill month: the cycle ending on the home's meter-read day in that month |
| Meter reading, Ft, VAT | not in any barcode; entered by hand |

The user is told to check the numbers against the paper bill before saving.

## Not covered yet

* **MEA (กฟน.)**: no sample yet. Its payment barcode should give the amount; a
  sample would show whether another barcode carries kWh.
* Photos where the barcodes are blurred, cut off or strongly tilted. The user
  gets a hint to photograph the bottom of the bill clearly, or can type the
  values.
