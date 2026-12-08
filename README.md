# Saboot: return claim evidence

Saboot records unboxing videos and photos for Meesho return claims. It runs entirely in the browser (Chrome). There is no server, and no video or photo is ever uploaded. Every file is saved straight to your computer, named by the AWB number.

Live app: https://saboot-steel.vercel.app

## How to use

1. Open the app in Chrome.
2. In **Settings**, add your Meesho account names and choose a save folder (for example Documents/Saboot).
3. On the **Record** tab, click **Turn on camera**.
4. Pick the account at the top, then scan or type the reverse AWB from the return packet.
5. Click **Start recording**. Recording only starts when you click.
6. Follow the checklist and click **Take photo** (or press Space) at each step:
   - Sealed packet
   - Packet ID (enter it first)
   - Reverse waybill
   - Product, all sides
7. Fill in the packet condition, issue and sub order number, then click **Stop & save**.
8. The claim kit opens. Copy each field into the Meesho "Raise a Ticket" form and upload the files from the folder.
9. After filing the claim, delete that folder yourself.

## Where files go

```
<your folder> / <Account> / Returns / <AWB>_<date> /
    <AWB>_unboxing.mp4
    <AWB>_packet.jpg
    <AWB>_packet-id.jpg
    <AWB>_waybill.jpg
    <AWB>_product.jpg
    <AWB>_claim.txt
```

Without a chosen folder, or in a browser other than Chrome or Edge, the same files go to Downloads.

## Claims and cloud sync

The **Pending** tab lists returns that still need a claim, with the days left before the deadline (change the deadline in Settings). Mark a claim as filed once you raise the Meesho ticket.

Sign in with Google (top right, or Settings → Cloud sync) to keep your settings and claim records in the cloud. They then show up in any browser where you sign in. Only text is synced (settings, AWB, sub order, packet ID, issue, dates, status). Videos and photos never leave your computer.

Cloud sync uses a free Firebase project (Firestore in Mumbai, Google sign-in). Each user can only read and write their own data, enforced by these Firestore rules:

```
match /users/{uid} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
  match /{document=**} {
    allow read, write: if request.auth != null && request.auth.uid == uid;
  }
}
```

## Technical

Plain HTML, CSS and JavaScript with no build step. It uses getUserMedia, MediaRecorder, Canvas (for the watermark), the File System Access API (to save into a folder) and Web Audio (for click sounds). It runs on any static host (Vercel, Cloudflare Pages, GitHub Pages). The camera needs https.
