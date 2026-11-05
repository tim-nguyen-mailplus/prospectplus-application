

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

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    ...appHostingPublicEnv,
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
    webpackMemoryOptimizations: true,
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
