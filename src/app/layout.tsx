
import type { Metadata, Viewport } from 'next'
import { Inter, Fraunces } from 'next/font/google'
import Script from "next/script";
import './globals.css'
import { AppLayout } from './app-layout'
import { Toaster } from "@/components/ui/toaster"
import { AuthProvider } from '@/hooks/use-auth'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { LoadingProvider, GlobalLoader } from '@/hooks/use-loading'
import { CallNotificationListener } from '@/components/call-notification-listener'
import { PermissionsProvider } from '@/hooks/use-permissions'
import { SyncProgressWidget } from '@/components/sync/sync-progress-widget'
import { OnboardingProvider } from '@/components/onboarding/onboarding-provider'
import { DialingSessionProvider } from '@/hooks/use-dialing-session'
import { PerformanceProvider } from '@/hooks/use-performance'
import { BuildVersionChecker } from '@/components/build-version-checker'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
})

const fraunces = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-fraunces',
})

export const viewport: Viewport = {
  themeColor: '#095c7b',
}

export const metadata: Metadata = {
  metadataBase: new URL('https://prospectplus.com.au'),
  title: 'ProspectPlus | MailPlus CRM',
  description: 'AI-powered CRM for leads management by MailPlus Australia.',
  openGraph: {
    title: 'ProspectPlus | MailPlus Leads CRM',
    description: 'AI-powered CRM for leads management by MailPlus Australia.',
    url: 'https://prospectplus.com.au',
    siteName: 'ProspectPlus',
    images: [
      {
        url: '/og-image.jpg',
        width: 600,
        height: 600,
        alt: 'MailPlus Logo',
      },
    ],
    locale: 'en_AU',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'ProspectPlus | MailPlus Leads CRM',
    description: 'AI-powered CRM for leads management by MailPlus Australia.',
    images: ['/og-image.jpg'],
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-ECGD82STP1"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());

            gtag('config', 'G-ECGD82STP1');
          `}
        </Script>
      </head>
      <body
        suppressHydrationWarning
        className={`${inter.variable} ${fraunces.variable} font-body antialiased`}
      >
        <AuthProvider>
          <LoadingProvider>
            <SidebarProvider>
              <TooltipProvider delayDuration={300} skipDelayDuration={500}>
                <CallNotificationListener />
                <PermissionsProvider>
                  <OnboardingProvider>
                    <DialingSessionProvider>
                      <PerformanceProvider>
                        <AppLayout>{children}</AppLayout>
                      </PerformanceProvider>
                      <BuildVersionChecker />
                    </DialingSessionProvider>
                  </OnboardingProvider>
                </PermissionsProvider>
                <GlobalLoader />
                <SyncProgressWidget />
              </TooltipProvider>
            </SidebarProvider>
          </LoadingProvider>
          <Toaster />
        </AuthProvider>
      </body>
    </html>
  )
}
