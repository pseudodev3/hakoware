export const SITE_URL = 'https://hakoware.xyz';
export const SHARE_IMAGE = `${SITE_URL}/hakoware-social.png`;

export const HOMEPAGE_FAQ = [
  [
    'Do we both need an account?',
    'Yes. Invite someone by @username if they already play, or by email if they are new. You can share the invite link with them. The contract begins after they accept.'
  ],
  [
    'Do I have to check in every day?',
    'You choose the pace together. The classic contract gives you a three-day window; Long Distance gives you four. Daily modes are there if you want a tighter rhythm.'
  ],
  [
    'What happens if I miss a check-in?',
    'In-game debt builds when you miss your agreed window. A check-in helps you recover. Aura and debt have no cash value. Public bankruptcy visibility is controlled in your privacy settings.'
  ],
  [
    'Can we just talk?',
    'Yes. Your friend space supports text and voice messages. An eligible message can also count as a check-in, so staying in touch is the point.'
  ]
];

export const PUBLIC_PAGES = {
  '/': {
    title: 'Hakoware · Stay in touch with close friends, no feeds',
    description: 'A quiet, playful space for your closest friends. Private Duo chats, keepsakes, sealed notes, real-life plans, and quick games built for real relationships.'
  },
  '/close-friends': {
    title: 'Private space for close friends, without feeds · Hakoware',
    description: 'Keep a small table of 8 close friends instead of an endless algorithmic feed. Private chats, keepsakes, real-life hangout plans, and gentle check-in rhythms.'
  },
  '/long-distance': {
    title: 'Stay close with long-distance friends · Hakoware',
    description: 'Stay in touch across time zones without pressure. Send voice notes, seal time-capsule messages for later, share care postcards, and grow your Duo at your own pace.'
  },
  '/tabletop-games': {
    title: 'Quick tabletop games and card duels with friends · Hakoware',
    description: 'Play effortless turn-based Four in a Row, Tic-Tac-Toe, Rock Paper Scissors, and veiled card duels with friends right inside your private chat.'
  },
  '/privacy': {
    title: 'Hakoware Privacy Policy',
    description: 'How Hakoware handles account information, private messages, voice notes, cosmetic purchases and your privacy choices.'
  },
  '/terms': {
    title: 'Hakoware Terms of Use',
    description: 'The rules for using Hakoware, its friendship contracts, check-ins, social game mechanics and shared content.'
  },
  '/community': {
    title: 'Hakoware Community Guidelines',
    description: 'Keep Hakoware playful. Our community guidelines cover respectful play, privacy, fair competition and reporting abuse.'
  },
  '/contact': {
    title: 'Contact Hakoware',
    description: 'Contact Hakoware for account help, game questions, privacy requests and security or safety reports.'
  }
};

const privateQueries = ['view', 'join', 'cosmetic_order', 'checkout', 'event', 'contract', 'spark', 'reply', 'invite', 'token'];

export const metadataForLocation = ({ pathname = '/', search = '' } = {}, authenticated = false) => {
  const path = pathname.replace(/\/+$/, '') || '/';
  const page = PUBLIC_PAGES[path];
  const query = new URLSearchParams(search);
  const privateView = !page || privateQueries.some(key => query.has(key)) || (authenticated && path === '/');
  return {
    ...(page || { title: 'Your Hakoware space', description: 'Sign in to your Hakoware account to continue your shared story.' }),
    canonical: SITE_URL + (page ? path : '/'),
    robots: privateView ? 'noindex, nofollow' : 'index, follow, max-image-preview:large',
    public: !privateView
  };
};

export const siteSchema = (path = '/') => {
  const normalizedPath = path.replace(/\/+$/, '') || '/';
  const page = PUBLIC_PAGES[normalizedPath] || PUBLIC_PAGES['/'];
  const graph = [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'Hakoware',
      url: SITE_URL,
      logo: `${SITE_URL}/hakoware-mark-v2.jpg`,
      email: 'hakoware265@gmail.com'
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'Hakoware',
      url: SITE_URL,
      inLanguage: ['en', 'zh-CN'],
      publisher: { '@id': `${SITE_URL}/#organization` }
    },
    {
      '@type': 'WebApplication',
      '@id': `${SITE_URL}/#app`,
      name: 'Hakoware',
      url: SITE_URL,
      description: PUBLIC_PAGES['/'].description,
      applicationCategory: 'SocialNetworkingApplication',
      operatingSystem: 'Web, iOS, Android',
      browserRequirements: 'Requires JavaScript and a modern web browser.',
      isAccessibleForFree: true,
      inLanguage: ['en', 'zh-CN'],
      publisher: { '@id': `${SITE_URL}/#organization` }
    }
  ];

  if (normalizedPath === '/') {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${SITE_URL}/#faq`,
      mainEntity: HOMEPAGE_FAQ.map(([question, answer]) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: answer
        }
      }))
    });
  } else {
    graph.push({
      '@type': 'WebPage',
      '@id': `${SITE_URL}${normalizedPath}#webpage`,
      url: `${SITE_URL}${normalizedPath}`,
      name: page.title,
      description: page.description,
      isPartOf: { '@id': `${SITE_URL}/#website` },
      inLanguage: 'en'
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph
  };
};
