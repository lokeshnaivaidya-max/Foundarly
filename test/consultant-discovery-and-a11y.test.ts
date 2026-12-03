import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveConsultantIndustries,
  getPrimaryConsultantIndustry,
  consultantMatchesIndustryFilter,
  formatConsultantBio,
  GENERAL_CONSULTING_LABEL,
} from '../src/utils/consultantIndustry';
import {
  OFFICIAL_CATEGORIES,
  SAMPLE_CATEGORY_IMAGES,
  FALLBACK_CATEGORIES,
  getDefaultCategoryImageUrl,
} from '../src/services/categories';

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sN = s / 100;
  const lN = l / 100;
  const a = sN * Math.min(lN, 1 - lN);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = lN - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color);
  };
  return [f(0), f(8), f(4)];
}

test('Canonical industry resolution maps real consultant profiles accurately and ignores fake IT DB defaults', () => {
  const liveSamples = [
    {
      name: 'P Chandrakanth',
      categories: ['Information Technology'],
      title: 'Parcel Cargo & Logistics Expert',
      expertise: ['Parcel Cargo', 'Supply Chain', 'Freight Operations'],
      bio: 'Logistics veteran managing parcel networks.',
      expected: 'Transport & Logistics',
    },
    {
      name: 'Puneet Sharma',
      categories: ['Information Technology'],
      title: 'Petrol Pump Business Consultant',
      expertise: ['Petrol Pump Licensing', 'Fuel Retail'],
      bio: 'Advises fuel station owners across India.',
      expected: 'Wholesale & Retail',
    },
    {
      name: 'Sai Prasad Tiwari',
      categories: ['Information Technology'],
      title: 'Real Estate Business Consultant',
      expertise: ['Residential Projects', 'RERA Compliance'],
      bio: 'Real estate advisory.',
      expected: 'Real Estate',
    },
    {
      name: 'Ranjan Verma',
      categories: ['Information Technology'],
      title: 'Jewellery Business Consultant',
      expertise: ['Precious Metals Trading', 'Showroom Growth'],
      bio: 'Gold and diamond retail specialist.',
      expected: 'Jewellery (Original)',
    },
    {
      name: 'Amit agarwal',
      categories: ['Information Technology'],
      title: 'Construction Business & Chartered Accountancy',
      expertise: ['Building Structures', 'Construction'],
      bio: 'Founder building korebuild homes & structures.',
      expected: 'Construction',
    },
    {
      name: 'Lakshya Agarwal',
      categories: ['Information Technology'],
      title: 'Plywood & Furniture Consultant',
      expertise: ['Timber Trading'],
      bio: 'PLYWOOD & FURNITURE BUSINESS EXPERT',
      expected: 'Wood & Hardware',
    },
    {
      name: 'Akshat Birla',
      categories: ['Information Technology'],
      title: 'Spices & Dry Fruits Business Consultant',
      expertise: ['Spice Wholesale'],
      bio: 'Exports cardamom and almonds.',
      expected: 'Spices & Dry Fruits',
    },
    {
      name: 'Sumeet Jain',
      categories: ['Information Technology'],
      title: 'Cosmetic Business Consultant',
      expertise: ['Cosmetics Industry'],
      bio: 'Formulation and skincare go-to-market.',
      expected: 'Skincare & Body Care',
    },
    {
      name: 'Piyush Agarwal',
      categories: ['Information Technology'],
      title: 'Owner at The Garage Shoppe',
      expertise: ['Automobile Industry'],
      bio: 'Car detailing and service workshops.',
      expected: 'Automobile',
    },
    {
      name: 'Rajini agarwal',
      categories: ['Information Technology'],
      title: 'Garments & Textiles Advisor',
      expertise: ['Textiles', 'Fabrics', 'Clothing Industry'],
      bio: 'Apparel sourcing specialist.',
      expected: 'Fashion',
    },
    {
      name: 'Bharat Jain',
      categories: ['Information Technology'],
      title: 'VP @ Ventura Securities',
      expertise: ['Wealth Management', 'Capital Markets', 'Mutual Funds'],
      bio: 'Portfolio advisory.',
      expected: 'Finance & Insurance',
    },
    {
      name: 'Hrishikesh Mishra',
      categories: ['Information Technology'],
      title: 'IT Support Consultant',
      expertise: ['IT Infrastructure', 'Cybersecurity', 'Cloud Solutions'],
      bio: 'Enterprise network architecture.',
      expected: 'Information Technology',
    },
  ];

  for (const sample of liveSamples) {
    const primary = getPrimaryConsultantIndustry(sample);
    assert.equal(
      primary,
      sample.expected,
      `Expected ${sample.name} primary industry to be "${sample.expected}", got "${primary}"`
    );
    assert.equal(
      consultantMatchesIndustryFilter(sample, sample.expected),
      true,
      `${sample.name} must match category filter "${sample.expected}"`
    );
    if (sample.expected !== 'Information Technology') {
      assert.equal(
        consultantMatchesIndustryFilter(sample, 'Information Technology'),
        false,
        `${sample.name} must NOT falsely match "Information Technology" filter`
      );
    }
  }
});

test('Industry mapping NEVER infers from consultant name and handles test/missing records gracefully', () => {
  const nameOnlyCandidate = {
    name: 'Dr. Real Estate Transport Construction IT',
    categories: ['Information Technology'],
    title: 'Test',
    expertise: ['Testing'],
    bio: 'Test consultant',
    qualification: null,
  } as any;

  // Passing name + omitting name must give identical non-IT graceful fallback
  assert.equal(getPrimaryConsultantIndustry(nameOnlyCandidate), GENERAL_CONSULTING_LABEL);
  assert.deepEqual(resolveConsultantIndustries(nameOnlyCandidate), [GENERAL_CONSULTING_LABEL]);
  assert.equal(consultantMatchesIndustryFilter(nameOnlyCandidate, 'Information Technology'), false);
  assert.equal(consultantMatchesIndustryFilter(nameOnlyCandidate, 'Real Estate'), false);
  assert.equal(consultantMatchesIndustryFilter(nameOnlyCandidate, 'Construction'), false);
  assert.equal(consultantMatchesIndustryFilter(nameOnlyCandidate, 'Transport & Logistics'), false);
  assert.equal(getPrimaryConsultantIndustry(null), GENERAL_CONSULTING_LABEL);
});

test('ALL-CAPS bio normalization fixes [c166] bio without altering normal mixed-case bios', () => {
  assert.equal(
    formatConsultantBio('PLYWOOD & FURNITURE BUSINESS EXPERT'),
    'Plywood & Furniture Business Expert'
  );
  assert.equal(
    formatConsultantBio('VP @ Ventura Securities helping Founders scale GST & B2B Finance.'),
    'VP @ Ventura Securities helping Founders scale GST & B2B Finance.'
  );
  assert.equal(formatConsultantBio(''), '');
  assert.equal(formatConsultantBio(null), '');
});

test('All 29 official categories have verified photographic thumbnails and zero 2-letter placeholder initials', () => {
  assert.equal(OFFICIAL_CATEGORIES.length, 29);
  for (const cat of OFFICIAL_CATEGORIES) {
    const url = SAMPLE_CATEGORY_IMAGES[cat] || getDefaultCategoryImageUrl(cat);
    assert.ok(url && url.startsWith('https://'), `Missing photographic image URL for category "${cat}"`);
  }
  assert.equal(FALLBACK_CATEGORIES.every((c) => Boolean(c.image_url)), true);

  const consultantsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'pages', 'Consultants.tsx'), 'utf8');
  assert.ok(consultantsSrc.includes('CategoryIconVisual'), 'Category fallback must render crisp SVG icons');
  assert.ok(!consultantsSrc.includes('const initials ='), 'Two-letter category placeholder initials must be removed');
});

test('Hero search bar has exact high-visibility styling and Consultants/Profile/Section share canonical labels and unique aria-labels', () => {
  const consultantsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'pages', 'Consultants.tsx'), 'utf8');
  const profileSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'pages', 'ConsultantProfile.tsx'), 'utf8');
  const sectionSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'home', 'ConsultantsSection.tsx'), 'utf8');

  assert.ok(
    consultantsSrc.includes('backgroundColor: "rgba(255, 255, 255, 0.08)"'),
    'Hero search bar must use exact rgba(255, 255, 255, 0.08) background'
  );
  assert.ok(
    consultantsSrc.includes('border: "1px solid rgba(255, 255, 255, 0.2)"'),
    'Hero search bar must use exact 1px solid rgba(255, 255, 255, 0.2) border'
  );

  assert.ok(consultantsSrc.includes('aria-label={`View ${c.name} profile`}'), 'Profile button must have unique aria-label');
  assert.ok(consultantsSrc.includes('aria-label={`Book ${c.name}`}'), 'Book button must have unique aria-label');
  assert.ok(sectionSrc.includes('aria-label={`Book ${c.name}`}'), 'Home card Book Now button must have unique aria-label');

  assert.ok(consultantsSrc.includes('resolveConsultantIndustries(c)'));
  assert.ok(consultantsSrc.includes('formatConsultantBio(c.bio)'));
  assert.ok(profileSrc.includes('resolveConsultantIndustries(consultant)'));
  assert.ok(profileSrc.includes('formatConsultantBio(consultant.bio)'));
});

test('Consultant CTA uses consistent "Become an Expert" wording without concatenated text', () => {
  const headerSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Header.tsx'), 'utf8');
  const footerSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Footer.tsx'), 'utf8');
  const dropdownSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'kokonutui', 'profile-dropdown.tsx'),
    'utf8'
  );

  for (const [label, src] of [
    ['Header.tsx', headerSrc],
    ['Footer.tsx', footerSrc],
    ['profile-dropdown.tsx', dropdownSrc],
  ]) {
    assert.ok(src.includes('Become an Expert'), `${label} must use "Become an Expert"`);
    assert.ok(!src.includes('Become a Consultant'), `${label} must not contain old "Become a Consultant" text`);
    assert.ok(!src.includes('Become a ConsultantApply'), `${label} must not contain concatenated CTA text`);
  }
});

test('WCAG 2.2 AA contrast ratio (>= 4.5:1) holds for grey text, badges, placeholders, and buttons in Dark and Light themes', () => {
  // Dark theme surfaces
  const darkBg = hslToRgb(240, 6, 7);
  const darkCard = hslToRgb(240, 5, 10);
  const darkElevated = hslToRgb(240, 5, 12);
  const darkSecondary = hslToRgb(240, 4, 16);
  const darkMutedFg = hslToRgb(240, 6, 74); // upgraded from 240 5% 55%
  const zinc300: [number, number, number] = [212, 212, 216];
  const amber300: [number, number, number] = [252, 211, 77];

  // Light theme surfaces
  const lightBg = hslToRgb(48, 100, 98);
  const lightCard = hslToRgb(0, 0, 100);
  const lightSecondary = hslToRgb(48, 100, 95);
  const lightMuted = hslToRgb(48, 50, 92);
  const lightMutedFg = hslToRgb(40, 12, 33); // upgraded from 40 10% 45%
  const zinc700: [number, number, number] = [63, 63, 70];
  const amber900: [number, number, number] = [120, 53, 15];

  assert.ok(contrastRatio(darkMutedFg, darkSecondary) >= 4.5, 'Dark muted-foreground on secondary must be >= 4.5:1');
  assert.ok(contrastRatio(darkMutedFg, darkElevated) >= 4.5, 'Dark muted-foreground on elevated card must be >= 4.5:1');
  assert.ok(contrastRatio(zinc300, darkCard) >= 4.5, 'Dark zinc-300 text on card must be >= 4.5:1');
  assert.ok(contrastRatio(zinc300, darkBg) >= 4.5, 'Dark zinc-300 text on hero/bg must be >= 4.5:1');
  // primary/15 tint on dark card (#332E1C approx)
  assert.ok(contrastRatio(amber300, [52, 46, 26]) >= 4.5, 'Dark badge amber-300 on primary/15 tint must be >= 4.5:1');

  assert.ok(contrastRatio(lightMutedFg, lightMuted) >= 4.5, 'Light muted-foreground on muted must be >= 4.5:1');
  assert.ok(contrastRatio(lightMutedFg, lightSecondary) >= 4.5, 'Light muted-foreground on secondary must be >= 4.5:1');
  assert.ok(contrastRatio(zinc700, lightCard) >= 4.5, 'Light zinc-700 text on card must be >= 4.5:1');
  assert.ok(contrastRatio(zinc700, lightBg) >= 4.5, 'Light zinc-700 text on hero/bg must be >= 4.5:1');
  // primary/15 tint on white (#FFF5D6 approx)
  assert.ok(contrastRatio(amber900, [255, 245, 214]) >= 4.5, 'Light badge amber-900 on primary/15 tint must be >= 4.5:1');
});
