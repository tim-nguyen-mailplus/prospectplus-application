

const fs = require('fs');
const path = require('path');

// Automatically load NEXT_PUBLIC_* plain values from apphosting.yaml for localhost development
// if they are not already set in process.env / .env.local
function loadPublicEnvFromAppHosting() {
  const fallbackEnv = {};
  try {
    const yamlPath = path.join(__dirname, 'apphosting.yaml');
    if (fs.existsSync(yamlPath)) {
      const content = fs.readFileSync(yamlPath, 'utf8');
      const regex = /-\s*variable:\s*(NEXT_PUBLIC_[A-Z0-9_]+)\s*\r?\n\s*value:\s*([^\r\n]+)/g;
      let match;
      while ((match = regex.exec(content)) !== null) {
        const varName = match[1].trim();
        const rawVal = match[2].trim().replace(/^['"]|['"]$/g, '');
        if (varName && rawVal && !process.env[varName]) {
          fallbackEnv[varName] = rawVal;
          process.env[varName] = rawVal;
        }
      }
    }
  } catch (err) {
    // Ignore YAML read errors
  }
  return fallbackEnv;
}

const appHostingPublicEnv = loadPublicEnvFromAppHosting();

const BUILD_ID =
  process.env.NEXT_PUBLIC_BUILD_ID ||
  process.env.GITHUB_SHA ||
  process.env.COMMIT_SHA ||
  `build-${Date.now()}`;

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    ...appHostingPublicEnv,
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
  },
  async headers() {
    const isProd = process.env.NODE_ENV === 'production';
    return [
      {
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: isProd
              ? 'public, max-age=31536000, immutable'
              : 'no-store, no-cache, must-revalidate, max-age=0',
          },
        ],
      },
      {
        source: '/api/version',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, max-age=0',
          },
        ],
      },
      {
        source: '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff|woff2)$).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, must-revalidate',
          },
        ],
      },
    ];
  },
  skipTrailingSlashRedirect: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'mailplus.com.au',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        port: '',
        pathname: '/**',
      }
    ],
  },
  serverExternalPackages: [
    'firebase-admin',
    'genkit',
    '@genkit-ai/google-genai',
    'xlsx',
    'docx',
    'nodemailer',
    '@azure/msal-node',
    '@microsoft/microsoft-graph-client',
    'qrcode',
    'otplib',
  ],
  productionBrowserSourceMaps: false,
  experimental: {
    webpackMemoryOptimizations: process.env.NODE_ENV === 'production',
    preloadEntriesOnStart: false,
    optimizePackageImports: ['lucide-react', 'recharts', 'date-fns'],
  },
  webpack: (config) => {
    config.watchOptions = {
      ignored: ['**/flutter_app/**', '**/node_modules/**'],
    };
    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...config.resolve.alias,
      html2canvas: 'html2canvas-pro',
    };
    return config;
  },
};

module.exports = nextConfig;
