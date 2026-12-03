import { OFFICIAL_CATEGORIES } from '@/services/categories';

export const GENERAL_CONSULTING_LABEL = 'General Consulting';

export interface ConsultantIndustryInput {
  categories?: string[] | null;
  title?: string | null;
  expertise?: string[] | null;
  bio?: string | null;
  qualification?: string | null;
}

const OFFICIAL_CATEGORY_LOOKUP = new Map<string, string>(
  OFFICIAL_CATEGORIES.map((category) => [category.toLowerCase(), category])
);

const CATEGORY_ALIASES: Record<string, string> = {
  it: 'Information Technology',
  'information technology': 'Information Technology',
  'tech & software': 'Information Technology',
  software: 'Information Technology',
  ai: 'Artificial Intelligence',
  'artificial intelligence': 'Artificial Intelligence',
  transport: 'Transport & Logistics',
  logistics: 'Transport & Logistics',
  'transport & logistics': 'Transport & Logistics',
  agriculture: 'Agriculture & Forestry',
  forestry: 'Agriculture & Forestry',
  'agriculture & forestry': 'Agriculture & Forestry',
  construction: 'Construction',
  'real estate': 'Real Estate',
  finance: 'Finance & Insurance',
  insurance: 'Finance & Insurance',
  'finance & insurance': 'Finance & Insurance',
  jewellery: 'Jewellery (Original)',
  jewelry: 'Jewellery (Original)',
  'jewellery (original)': 'Jewellery (Original)',
  'jewellery (artificial)': 'Jewellery (Artificial)',
  'imitation jewellery': 'Jewellery (Artificial)',
  'media & entertainment': 'Media & Entertainment',
  'digital marketing': 'Media & Entertainment',
  media: 'Media & Entertainment',
  plastic: 'Plastic',
  packaging: 'Packaging',
  steel: 'Steel, Aluminium & Copper',
  'steel, aluminium & copper': 'Steel, Aluminium & Copper',
  electrical: 'Electrical',
  electronics: 'Electronics',
  skincare: 'Skincare & Body Care',
  cosmetics: 'Skincare & Body Care',
  'skincare & body care': 'Skincare & Body Care',
  travel: 'Travelling',
  travelling: 'Travelling',
  'import & export': 'Import & Export',
  exim: 'Import & Export',
  manufacturing: 'Manufacturing',
  wholesale: 'Wholesale & Retail',
  retail: 'Wholesale & Retail',
  'wholesale & retail': 'Wholesale & Retail',
  'fuel retail': 'Wholesale & Retail',
  'petrol pump': 'Wholesale & Retail',
  'food processing': 'Food Processing',
  spices: 'Spices & Dry Fruits',
  'dry fruits': 'Spices & Dry Fruits',
  'spices & dry fruits': 'Spices & Dry Fruits',
  fashion: 'Fashion',
  textiles: 'Fashion',
  clothing: 'Fashion',
  garments: 'Fashion',
  'wood & hardware': 'Wood & Hardware',
  plywood: 'Wood & Hardware',
  furniture: 'Wood & Hardware',
  automobile: 'Automobile',
  automotive: 'Automobile',
  'engineering equipment': 'Engineering Equipment',
  hotel: 'Lodging / Hotel',
  lodging: 'Lodging / Hotel',
  'lodging / hotel': 'Lodging / Hotel',
  hospitality: 'Lodging / Hotel',
  education: 'Education',
  healthcare: 'Healthcare',
};

interface IndustryRule {
  category: string;
  patterns: RegExp[];
}

const INDUSTRY_RULES: IndustryRule[] = [
  {
    category: 'Spices & Dry Fruits',
    patterns: [/\bspices?\b/i, /\bdry\s*fruits?\b/i, /\bmasala\b/i, /\bcashew|almond|cardamom|saffron\b/i],
  },
  {
    category: 'Jewellery (Artificial)',
    patterns: [/\bartificial\s+jewel/i, /\bimitation\s+jewel/i, /\bcostume\s+jewel/i],
  },
  {
    category: 'Jewellery (Original)',
    patterns: [/\bjewel(?:le)?ry\b/i, /\bprecious\s+metals?\b/i, /\bgoldsmith|diamond|bullion|gemstone\b/i],
  },
  {
    category: 'Wood & Hardware',
    patterns: [/\bplywood\b/i, /\bfurniture\b/i, /\btimber\b/i, /\bwood\s*(?:&|and)?\s*hardware\b/i, /\bhardware\b/i, /\blaminate|veneer\b/i],
  },
  {
    category: 'Transport & Logistics',
    patterns: [/\blogistics\b/i, /\bcargo\b/i, /\bparcel\b/i, /\btransport(?:ation)?\b/i, /\bsupply\s*chain\b/i, /\bfreight\b/i, /\bwarehousing\b/i, /\bfleet\b/i, /\bcourier\b/i],
  },
  {
    category: 'Agriculture & Forestry',
    patterns: [/\bagriculture\b/i, /\bagri[-\s]?(?:business|tech)?\b/i, /\bforestry\b/i, /\bfarming\b/i, /\bcrop\b/i, /\bhorticulture\b/i, /\birrigation\b/i, /\bdairy\s+farm/i],
  },
  {
    category: 'Construction',
    patterns: [/\bconstruction\b/i, /\bcivil\s+engineer/i, /\bbuilding\b/i, /\bstructures?\b/i, /\binfrastructure\b/i, /\bcontractor\b/i, /\barchitect/i],
  },
  {
    category: 'Real Estate',
    patterns: [/\breal\s*estate\b/i, /\bproperty\b/i, /\bproperties\b/i, /\brealty\b/i, /\bbrokerage\b/i, /\brera\b/i, /\bland\s+development\b/i],
  },
  {
    category: 'Automobile',
    patterns: [/\bautomobile\b/i, /\bautomotive\b/i, /\bgarage\b/i, /\bmotor(?:s|cycle|car)?\b/i, /\bvehicle\b/i, /\bauto\s+parts?\b/i, /\bdealership\b/i],
  },
  {
    category: 'Skincare & Body Care',
    patterns: [/\bskincare\b/i, /\bbody\s*care\b/i, /\bcosmetics?\b/i, /\bbeauty\b/i, /\bpersonal\s+care\b/i, /\bderma\b/i],
  },
  {
    category: 'Fashion',
    patterns: [/\bfashion\b/i, /\btextiles?\b/i, /\bfabrics?\b/i, /\bgarments?\b/i, /\bclothing\b/i, /\bapparel\b/i, /\bboutique\b/i],
  },
  {
    category: 'Plastic',
    patterns: [/\bplastics?\b/i, /\bcarry\s*bag/i, /\bpoly(?:mer|thene|ethylene|propylene)\b/i, /\binjection\s+mould/i],
  },
  {
    category: 'Packaging',
    patterns: [/\bpackaging\b/i, /\bdisposable\s+products?\b/i, /\bcorrugated\b/i, /\bcarton/i, /\bpouches?\b/i],
  },
  {
    category: 'Manufacturing',
    patterns: [/\bmanufactur(?:er|ing)\b/i, /\bfactory\b/i, /\bproduction\s+line\b/i, /\bindustrial\s+production\b/i],
  },
  {
    category: 'Engineering Equipment',
    patterns: [/\bengineering\s+equipment\b/i, /\bmechanical\s+engineer/i, /\bmachinery\b/i, /\btooling\b/i, /\bcnc\b/i, /\bheavy\s+equipment\b/i],
  },
  {
    category: 'Steel, Aluminium & Copper',
    patterns: [/\bsteel\b/i, /\balumini?um\b/i, /\bcopper\b/i, /\bmetallurgy\b/i, /\bfoundry\b/i, /\bscrap\s+metal\b/i],
  },
  {
    category: 'Electrical',
    patterns: [/\belectrical\b/i, /\bswitchgear\b/i, /\btransformer\b/i, /\bsolar\s+power\b/i, /\bpower\s+distribution\b/i, /\bwiring\b/i],
  },
  {
    category: 'Electronics',
    patterns: [/\belectronics\b/i, /\bsemiconductor\b/i, /\bpcb\b/i, /\bembedded\s+systems?\b/i, /\bconsumer\s+appliances?\b/i],
  },
  {
    category: 'Finance & Insurance',
    patterns: [
      /\bchartered\s+accountan/i,
      /\btaxation\b/i,
      /\bauditing\b/i,
      /\bgst\b/i,
      /\bfinance\b/i,
      /\bfinancial\b/i,
      /\binsurance\b/i,
      /\bwealth\s+management\b/i,
      /\bcapital\s+markets?\b/i,
      /\bmutual\s+funds?\b/i,
      /\bsecurities\b/i,
      /\bbanking\b/i,
      /\binvestment\b/i,
    ],
  },
  {
    category: 'Wholesale & Retail',
    patterns: [
      /\bwholesale\b/i,
      /\bretail\b/i,
      /\bpetrol\s*pump\b/i,
      /\bfuel\s+retail\b/i,
      /\bfuel\s+station\b/i,
      /\bdealer\s+margin\b/i,
      /\bfranchise\b/i,
      /\bdistribution\s+channel\b/i,
    ],
  },
  {
    category: 'Media & Entertainment',
    patterns: [
      /\bdigital\s+marketing\b/i,
      /\bsocial\s+media\b/i,
      /\bcontent\s+moderat/i,
      /\bmedia\b/i,
      /\bentertainment\b/i,
      /\bbranding\b/i,
      /\badvertising\b/i,
      /\binfluencer\b/i,
      /\bseo\b/i,
    ],
  },
  {
    category: 'Lodging / Hotel',
    patterns: [/\bhotel\b/i, /\blodging\b/i, /\bresort\b/i, /\bhospitality\b/i, /\bhomestay\b/i],
  },
  {
    category: 'Travelling',
    patterns: [/\btravel(?:ling)?\b/i, /\btourism\b/i, /\btour\s+operator\b/i, /\bticketing\b/i],
  },
  {
    category: 'Import & Export',
    patterns: [/\bimport\b/i, /\bexport\b/i, /\bexim\b/i, /\bcustoms\b/i, /\binternational\s+trade\b/i],
  },
  {
    category: 'Food Processing',
    patterns: [/\bfood\s+process/i, /\bbakery\b/i, /\bbeverage\b/i, /\brestaurant\b/i, /\bcold\s+chain\b/i, /\bdairy\s+process/i],
  },
  {
    category: 'Healthcare',
    patterns: [/\bhealthcare\b/i, /\bmedical\b/i, /\bhospital\b/i, /\bclinic\b/i, /\bpharma/i, /\bbiotech\b/i],
  },
  {
    category: 'Education',
    patterns: [/\beducation\b/i, /\bedtech\b/i, /\bschool\b/i, /\buniversity\b/i, /\bcoaching\b/i, /\bcurriculum\b/i],
  },
  {
    category: 'Artificial Intelligence',
    patterns: [/\bartificial\s+intelligence\b/i, /\bmachine\s+learning\b/i, /\bdeep\s+learning\b/i, /\bgenerative\s+ai\b/i, /\bllm\b/i],
  },
  {
    category: 'Information Technology',
    patterns: [
      /\bit\s+support\b/i,
      /\bit\s+infrastructure\b/i,
      /\bcybersecurity\b/i,
      /\bcloud\s+solutions?\b/i,
      /\binformation\s+technology\b/i,
      /\bsoftware\b/i,
      /\bsaas\b/i,
      /\bdevops\b/i,
      /\bfull[-\s]?stack\b/i,
      /\bweb\s+development\b/i,
    ],
  },
];

function canonicalizeSingleCategory(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  return OFFICIAL_CATEGORY_LOOKUP.get(lower) || CATEGORY_ALIASES[lower] || null;
}

function scoreMatches(text: string): Map<string, number> {
  const scores = new Map<string, number>();
  if (!text.trim()) return scores;
  for (const rule of INDUSTRY_RULES) {
    let hits = 0;
    for (const pat of rule.patterns) {
      if (pat.test(text)) hits += 1;
    }
    if (hits > 0) {
      scores.set(rule.category, (scores.get(rule.category) || 0) + hits);
    }
  }
  return scores;
}

function isPlaceholderText(text: string): boolean {
  const normalized = text.trim().toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return true;
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const placeholderTokens = new Set(['test', 'testing', 'demo', 'sample', 'consultant', 'expert', 'general', 'na', 'n/a']);
  return tokens.every((t) => placeholderTokens.has(t));
}

/**
 * Resolves canonical industry tags strictly from a consultant's profile/database domain fields
 * (`categories`, `title`, `expertise`, `bio`, `qualification`) — NEVER from `name`.
 *
 * Explicit `["Information Technology"]` is treated as the unverified SQL column default
 * unless IT evidence is present in the consultant's actual domain fields.
 */
export function resolveConsultantIndustries(consultant: ConsultantIndustryInput | null | undefined): string[] {
  if (!consultant) return [GENERAL_CONSULTING_LABEL];

  // Deliberately exclude `name` — never infer industry from a person's name.
  const titleText = typeof consultant.title === 'string' ? consultant.title : '';
  const expertiseText = Array.isArray(consultant.expertise) ? consultant.expertise.join(' | ') : '';
  const bioText = typeof consultant.bio === 'string' ? consultant.bio : '';
  const qualificationText = typeof consultant.qualification === 'string' ? consultant.qualification : '';
  const combinedDomainText = [titleText, expertiseText, bioText, qualificationText].filter(Boolean).join(' \n ');

  const rawCategories = Array.isArray(consultant.categories)
    ? consultant.categories.map((c) => (typeof c === 'string' ? c.trim() : '')).filter(Boolean)
    : [];

  // Weighted inference from structured profile fields
  const weightedScores = new Map<string, number>();
  const addWeighted = (source: string, weight: number) => {
    const matches = scoreMatches(source);
    matches.forEach((hits, cat) => {
      weightedScores.set(cat, (weightedScores.get(cat) || 0) + hits * weight);
    });
  };

  addWeighted(titleText, 4);
  addWeighted(expertiseText, 3);
  addWeighted(bioText, 2);
  addWeighted(qualificationText, 1);

  const inferredRanked = Array.from(weightedScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat);

  // Explicit non-default categories take high priority when genuine domain tags are saved
  const explicitNonDefault: string[] = [];
  let hasExplicitIT = false;

  for (const rawCat of rawCategories) {
    const canonical = canonicalizeSingleCategory(rawCat);
    if (!canonical) continue;
    if (canonical === 'Information Technology') {
      hasExplicitIT = true;
      continue;
    }
    if (!explicitNonDefault.includes(canonical)) {
      explicitNonDefault.push(canonical);
    }
  }

  const ordered: string[] = [];
  for (const cat of explicitNonDefault) {
    if (!ordered.includes(cat)) ordered.push(cat);
  }
  for (const cat of inferredRanked) {
    if (!ordered.includes(cat)) ordered.push(cat);
  }

  // Only keep Information Technology if explicitly supported by IT domain fields
  if (hasExplicitIT && (weightedScores.get('Information Technology') || 0) > 0 && !ordered.includes('Information Technology')) {
    ordered.push('Information Technology');
  }

  if (ordered.length > 0) {
    return ordered.slice(0, 3);
  }

  // Fallback for missing / test / placeholder-only data — never default everyone to IT
  if (isPlaceholderText(combinedDomainText)) {
    return [GENERAL_CONSULTING_LABEL];
  }

  return [GENERAL_CONSULTING_LABEL];
}

export function getPrimaryConsultantIndustry(consultant: ConsultantIndustryInput | null | undefined): string {
  return resolveConsultantIndustries(consultant)[0] || GENERAL_CONSULTING_LABEL;
}

export function consultantMatchesIndustryFilter(
  consultant: ConsultantIndustryInput | null | undefined,
  selectedCategory: string
): boolean {
  if (!selectedCategory || selectedCategory === 'All') return true;
  const target = canonicalizeSingleCategory(selectedCategory) || selectedCategory.trim();
  const resolved = resolveConsultantIndustries(consultant);
  return resolved.some((cat) => cat.toLowerCase() === target.toLowerCase());
}

const UPPERCASE_WORDS_TO_KEEP = new Set([
  'IT',
  'AI',
  'ML',
  'B2B',
  'B2C',
  'D2C',
  'GST',
  'CA',
  'CFA',
  'CEO',
  'CFO',
  'COO',
  'CTO',
  'VP',
  'ROI',
  'KPI',
  'ERP',
  'CRM',
  'FMCG',
  'MSME',
  'SME',
  'UPI',
  'HR',
  'SEO',
  'SEM',
  'UK',
  'US',
  'USA',
  'UAE',
  'INR',
  'USD',
  'II',
  'III',
]);

const LOWERCASE_CONNECTORS = new Set(['and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'the']);

/**
 * Formats ALL-CAPS stored biographies (e.g., "PLYWOOD & FURNITURE BUSINESS EXPERT")
 * into clean standard casing ("Plywood & Furniture Business Expert") without modifying
 * biographies that already use normal mixed casing.
 */
export function formatConsultantBio(bio?: string | null): string {
  if (!bio || typeof bio !== 'string') return '';
  const trimmed = bio.trim();
  if (!trimmed) return '';

  const hasLetters = /[A-Za-z]/.test(trimmed);
  if (!hasLetters) return trimmed;

  const isAllCaps = trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase();
  if (!isAllCaps) {
    return trimmed;
  }

  let wordIndex = 0;
  return trimmed
    .split(/(\s+)/)
    .map((segment) => {
      if (/^\s+$/.test(segment)) return segment;
      const match = segment.match(/^([^A-Za-z0-9]*)([A-Za-z0-9][A-Za-z0-9'’-]*)([^A-Za-z0-9]*)$/);
      if (!match) return segment;
      const [, prefix, core, suffix] = match;
      const currentIdx = wordIndex++;
      const upper = core.toUpperCase();

      if (UPPERCASE_WORDS_TO_KEEP.has(upper)) {
        return `${prefix}${upper}${suffix}`;
      }

      const lower = core.toLowerCase();
      if (currentIdx > 0 && LOWERCASE_CONNECTORS.has(lower)) {
        return `${prefix}${lower}${suffix}`;
      }

      const titleCased = lower.charAt(0).toUpperCase() + lower.slice(1);
      return `${prefix}${titleCased}${suffix}`;
    })
    .join('');
}
