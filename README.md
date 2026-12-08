# Saboot: Return claim का सबूत

Meesho return claim के लिए unboxing video और photos बनाने का tool। ये सिर्फ़ browser (Chrome) में चलता है। कोई server नहीं है, और कोई video या photo कहीं upload नहीं होता। सारी files AWB number के नाम से सीधे आपके computer में save होती हैं।

## कैसे इस्तेमाल करें

1. Chrome में tool का link खोलें।
2. **Settings** में अपने Meesho accounts के नाम जोड़ें, और एक save folder चुनें (जैसे Documents/Saboot)।
3. **Return Claim** tab में "Camera चालू करें" दबाएँ।
4. ऊपर account चुनें, और return packet का reverse AWB scan करें या type करें।
5. **Recording शुरू करें** दबाएँ। Recording सिर्फ़ आपके click करने पर शुरू होती है।
6. Checklist के हिसाब से हर step पर **Photo लें** दबाएँ (या Space):
   - Packet बिना खोले
   - Packet ID (पहले Packet ID भरें)
   - Reverse waybill
   - Product हर तरफ़ से
7. Packet की हालत, Issue और Sub Order भरें, फिर **Stop और Save** दबाएँ।
8. Claim Kit खुलेगा। Meesho के "Raise a Ticket" form में हर field Copy करके डालें, और files उसी folder से upload करें।
9. Claim डालने के बाद वो folder खुद delete कर दें।

## Files कहाँ जाती हैं

```
<आपका folder> / <Account> / Returns / <AWB>_<तारीख> /
    <AWB>_unboxing.mp4
    <AWB>_packet.jpg
    <AWB>_packet-id.jpg
    <AWB>_waybill.jpg
    <AWB>_product-1.jpg
    <AWB>_claim.txt
```

Folder न चुना हो, या browser Chrome न हो, तो यही files Downloads में जाती हैं।

## Claims बाकी

ये tab आपके folder को पढ़कर दिखाता है कि किन returns का claim बाकी है, और deadline में कितने दिन बचे हैं (deadline Settings में बदल सकते हैं)।

## Technical

Plain HTML, CSS और JavaScript, बिना build step के। ये browser की इन सुविधाओं से चलता है: getUserMedia, MediaRecorder, Canvas (watermark), File System Access API (folder में save करना) और Web Audio (click की आवाज़)। किसी भी static hosting पर चल सकता है (Vercel, Cloudflare Pages, GitHub Pages)। Camera के लिए https ज़रूरी है।
