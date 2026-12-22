"""Indian English for a Hindi speaker: English words get Indian sounds, food words their Hindi ones."""
import re

# Said the way they are said in India, not the way an English dictionary guesses.
HINDI_WORDS = {
    "aloo": "आलू", "badam": "बादाम", "bhai": "भाई", "bhaji": "भाजी", "bhature": "भटूरे", "bhel": "भेल",
    "biryani": "बिरयानी", "biryanis": "बिरयानी", "chaat": "चाट", "chai": "चाय", "chettinad": "चेट्टीनाड",
    "chikki": "चिक्की", "chole": "छोले", "dabeli": "दाबेली", "dahi": "दही", "dal": "दाल", "desi": "देसी",
    "dosa": "डोसा", "dosas": "डोसा", "dum": "दम", "gulab": "गुलाब", "hakka": "हक्का", "hyderabadi": "हैदराबादी",
    "idli": "इडली", "idlis": "इडली", "jain": "जैन", "jamun": "जामुन", "jeera": "जीरा", "josh": "जोश",
    "kadai": "कढ़ाई", "kathi": "काठी", "khichdi": "खिचड़ी", "makhani": "मखनी", "manchurian": "मंचूरियन",
    "masala": "मसाला", "medu": "मेदु", "mysore": "मैसूर", "namaste": "नमस्ते", "paneer": "पनीर", "pani": "पानी",
    "paratha": "पराठा", "pav": "पाव", "puri": "पूरी", "rasmalai": "रसमलाई", "rava": "रवा", "rogan": "रोगन",
    "sambar": "सांभर", "schezwan": "शेज़वान", "tadka": "तड़का", "thali": "थाली", "tikka": "टिक्का",
    "upma": "उपमा", "vada": "वड़ा", "bengaluru": "बेंगलुरु", "chennai": "चेन्नई", "delhi": "दिल्ली",
    "hyderabad": "हैदराबाद", "mumbai": "मुंबई", "pune": "पुणे", "rupees": "रुपीज़",
}
WORD = re.compile(r"\b(" + "|".join(HINDI_WORDS) + r")\b", re.IGNORECASE)

# American sounds and their Indian English counterparts. Order matters.
SOUNDS = [
    ("ɾ", "t"),  # the American soft t in "water"
    ("θ", "\1"), ("ð", "\2"),
    ("t", "ʈ"), ("d", "ɖ"),
    ("\1", "tʰ"), ("\2", "d"),
    ("ɚ", "əɾ"), ("ɜːɹ", "əɾ"), ("ɜː", "əɾ"), ("ɹ", "ɾ"),
    ("w", "ʋ"), ("v", "ʋ"),
    ("ɖʒ", "dʒ"), ("ʈʃ", "tʃ"), ("əɾɾ", "əɾ"),
    ("oʊ", "oː"), ("eɪ", "eː"), ("ɑː", "aː"), ("ʌ", "ə"), ("ɐ", "ə"), ("ᵻ", "ɪ"),
]


# A clipped "can't" is easily heard as "can", which would reverse an allergy warning.
FULL = [("can't", "cannot"), ("won't", "will not"), ("n't", " not")]


def phonemes(text: str, phonemize) -> str:
    """`phonemize(text, language)` is the engine's own converter."""
    text = text.replace("\u2019", "'")
    for short, long in FULL:
        text = re.sub(short, long, text, flags=re.IGNORECASE)
    parts = []
    for piece in WORD.split(text):
        hindi = HINDI_WORDS.get(piece.lower())
        if hindi:
            parts.append(phonemize(hindi, "hi"))
        elif piece.strip():
            sounds = phonemize(piece, "en-us") if re.search(r"\w", piece) else piece.strip()
            for old, new in SOUNDS:
                sounds = sounds.replace(old, new)
            parts.append(sounds)
    return re.sub(r"\s+([,.;:!?])", r"\1", " ".join(p.strip() for p in parts))
