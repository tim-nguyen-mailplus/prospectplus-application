import PostHogReportingClient from "@/components/posthog-reporting-client";

export const metadata = {
  title: 'PostHog & Campaign Analytics',
  description: "View website traffic, conversion funnels, and social ad campaign attribution metrics.",
};

export default function PostHogAnalyticsPage() {
  return <PostHogReportingClient />;
}
