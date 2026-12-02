Read the attached photo of a paper laundry count slip. Do not run any commands or read any files; answer from the image only.

The slip lists laundry items in printed rows (Thai and English names) with handwritten counts. Read ONLY the handwritten numbers in the "CLINIC COUNT" column (the left column, next to the item names). Ignore the right "LAUNDRY COUNT" column, the dates, the weight and signatures.

For each item below return its count as an integer, or null when the row is blank or the number is unreadable. Never guess a number you cannot read.

item_code | Thai | English
ITM-0117 | ชุดคลุมขาว | White Bathrobe
ITM-0100 | ชุดคลุมน้ำเงิน | Blue Bathrobe
ITM-0101 | ชุดคลุมเทา | Grey Bathrobe
ITM-0102 | กางเกง ผญ S | Women's Shorts S
ITM-0103 | กางเกง ผญ M | Women's Shorts M
ITM-0104 | กางเกง ผญ L | Women's Shorts L
ITM-0105 | กางเกง ผช L | Men's Shorts L
ITM-0106 | กางเกง ผช XXL | Men's Shorts XXL
ITM-0107 | บรา S | Bra S
ITM-0108 | บรา M | Bra M
ITM-0109 | บรา L | Bra L
ITM-0080 | ถุงเท้า | Socks
ITM-0110 | ผ้าขนหนูใหญ่ | Large Towel
ITM-0111 | ผ้าสลิมหน้า | Facial Towel
ITM-0112 | ผ้าสลิมตัว | Body Towel
ITM-0023 | ผ้าเช็ดผม | Hair Towel
ITM-0113 | ผ้าเช็ดโต๊ะ | Table Cloth
ITM-0114 | พรม | Rug
ITM-0044 | ถุงมือ | Gloves
ITM-0006 | ปลอกหมอน | Pillow Case
ITM-0115 | ที่คาดผม | Headband
ITM-0116 | ผ้าคาดเตียง | Bed Scarf

If a handwritten line adds an item that is not in this list, put it in "unlisted" with its name as written and its count.
Return only JSON matching the given schema.