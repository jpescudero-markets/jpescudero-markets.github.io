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
    darwinex: '', // Rellenar cuando el DARWIN sea público (ej. https://www.darwinex.com/darwin/XXXX)
  },
  nav: [
    { label: 'Estudios', href: '/estudios' },
    { label: 'Cartera', href: '/cartera' },
    { label: 'Darwin', href: '/cartera#darwin' },
    { label: 'Método', href: '/sobre-mi' },
  ],
  repoArchitecture: [
    {
      name: 'jpescudero-markets/backtesting-engine',
      visibility: 'Privado',
      role: 'Motor propietario de ingesta tick/1m, simulación realista de costes, slippage y validación out-of-sample.',
      output: 'Exporta únicamente JSONs agregados y anónimos (study.json, equity.json).',
    },
    {
      name: 'jpescudero-markets/research-notebooks',
      visibility: 'Público (1 solo repo)',
      role: 'Colección única de Jupyter Notebooks organizados por carpeta (estudios/001-..., 002-...) con la base teórica y pruebas estadísticas.',
      output: 'Evita acabar con cientos de repositorios y protege el código del motor.',
    },
    {
      name: 'jpescudero-markets/jpescudero-markets.github.io',
      visibility: 'Público (este sitio)',
      role: 'Frontend editorial en Astro + MDX + KaTeX + laboratorios interactivos en Canvas que consumen los JSONs exportados.',
      output: 'Publicación automática vía GitHub Pages en cada push a main.',
    },
  ],
} as const;
