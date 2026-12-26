export const SITE = {
  brandTop: 'jpescudero',
  brandBottom: 'markets',
  name: 'Jorge Pérez Escudero',
  siteUrl: 'https://jpescudero-markets.github.io',
  title: 'jpescudero markets — Statistical Market Research',
  headline: 'Statistical studies, candle microstructure, and systematic portfolio tracking',
  shortBio:
    'Public notebook for applied quantitative research: visual studies on price behavior, reproducible hypotheses, and transparent portfolio tracking.',
  location: 'Madrid, Spain',
  links: {
    personalSite: 'https://jpescudero.github.io/',
    githubOrg: 'https://github.com/jpescudero-markets',
    githubPersonal: 'https://github.com/Jpescudero',
    notebooksRepo: 'https://github.com/jpescudero-markets/research-notebooks',
    linkedin: 'https://www.linkedin.com/in/jorge-p%C3%A9rez-escudero-62064b69/',
    email: 'jorgeperezescudero@gmail.com',
    twitter: '', // Fill in when active (e.g. https://x.com/your_handle)
    instagram: '', // Fill in when active (e.g. https://instagram.com/your_handle)
    darwinex: 'https://www.darwinex.com/darwin/QMO',
  },
  nav: [
    { label: 'Studies', href: '/studies' },
    { label: 'Portfolio', href: '/portfolio' },
    { label: 'Darwin QMO', href: '/portfolio#darwin' },
    { label: 'Contact', href: '/contact' },
  ],
} as const;
