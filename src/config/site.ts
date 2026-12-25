export const SITE = {
  brandTop: 'jpescudero',
  brandBottom: 'markets',
  name: 'Jorge Pérez Escudero',
  siteUrl: 'https://jpescudero-markets.github.io',
  title: 'jpescudero markets — Investigación estadística de mercados',
  headline: 'Estudios estadísticos, microestructura de velas y cartera sistemática',
  shortBio:
    'Cuaderno público de investigación cuantitativa aplicada: estudios visuales sobre comportamiento del precio, hipótesis reproducibles y seguimiento transparente de cartera.',
  location: 'Madrid, España',
  links: {
    personalSite: 'https://jpescudero.github.io/',
    githubOrg: 'https://github.com/jpescudero-markets',
    githubPersonal: 'https://github.com/Jpescudero',
    notebooksRepo: 'https://github.com/jpescudero-markets/research-notebooks',
    linkedin: 'https://www.linkedin.com/in/jorge-p%C3%A9rez-escudero-62064b69/',
    email: 'jorgeperezescudero@gmail.com',
    twitter: '', // Rellenar cuando la cuenta esté activa (ej. https://x.com/tu_usuario)
    instagram: '', // Rellenar cuando la cuenta esté activa (ej. https://instagram.com/tu_usuario)
    darwinex: '', // Rellenar cuando el DARWIN sea público (ej. https://www.darwinex.com/darwin/XXXX)
  },
  nav: [
    { label: 'Estudios', href: '/estudios' },
    { label: 'Cartera', href: '/cartera' },
    { label: 'Darwin', href: '/cartera#darwin' },
    { label: 'Contacto', href: '/contacto' },
  ],
} as const;
