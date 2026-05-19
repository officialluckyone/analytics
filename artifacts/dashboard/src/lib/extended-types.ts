import type { GA4Data, GoogleAdsData, MetaAdsData } from "@workspace/api-client-react";

export interface ChannelData {
  date?: string;
  channel: string;
  sessions: number;
  conversions?: number;
  users?: number;
  keyEvents?: number;
}

export interface DailySeriesPoint {
  date: string;
  sessions: number;
  activeUsers: number;
  keyEvents: number;
}

export interface GA4DataExtended extends GA4Data {
  dailyByChannel?: ChannelData[];
  dailySeries?: DailySeriesPoint[];
  phoneCalls?: number;
  webformConversions?: number;
  newUsers?: number;
  bounceRate?: number;
}

export interface CampaignRow {
  name: string;
  spendUsd: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  conversions: number;
  conversionRate: number;
  cpl: number;
}

export interface GoogleAdsDailyPoint {
  date: string;
  spendUsd: number;
  clicks: number;
  impressions: number;
  conversions?: number;
}

export interface GoogleAdsDataExtended extends GoogleAdsData {
  campaignList?: CampaignRow[];
  dailySeries?: GoogleAdsDailyPoint[];
  conversions?: number;
  conversionRate?: number;
  cpl?: number;
}

export interface MetaDailyPoint {
  date: string;
  spendUsd: number;
  impressions: number;
  clicks: number;
  conversions: number;
  cpl: number;
}

export interface MetaAdsDataExtended extends MetaAdsData {
  dailySeries?: MetaDailyPoint[];
  conversions?: number;
  cpl?: number;
}

export interface RawGA4TrafficRow {
  date: string;
  channelGroup: string;
  sourceMedium: string;
  sessions: number;
  totalUsers: number;
  keyEvents: number;
}

export interface RawGA4EventRow {
  date: string;
  eventName: string;
  channelGroup: string;
  totalUsers: number;
  keyEvents: number;
}

export interface RawGoogleAdsRow {
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  conversions: number;
  cpl: number;
}

export interface RawMetaAdsRow {
  date: string;
  spend: number;
  impressions: number;
  cpm: number;
  clicks: number;
  ctr: number;
  cpc: number;
  leads: number;
  cpl: number;
}

export interface RawDataResponse<T> {
  rows: T[];
  period: { startDate: string; endDate: string; label: string };
  cached?: boolean;
}
