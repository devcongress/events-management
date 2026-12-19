import type { Context } from 'hono';
import type { WebsiteMerchVisibilityState } from '@/lib/annual-conference-website-merch';
import { readData, updateData } from '@/lib/mock-db';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import type { AppBindings } from '@/server/http/app-bindings';

const MOCK_MERCH_SETTINGS_FILE = 'annual-conference-website-merch.json';

interface MockWebsiteMerchRecord {
  edition_id: string;
  year: number;
  visible: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

interface EditionMerchRow {
  website_merch_visible?: boolean | null;
  website_merch_updated_at?: string | null;
  website_merch_updated_by?: string | null;
}

export function createAnnualConferenceWebsiteMerchRepository(c?: Context<AppBindings>) {
  const useSupabase = isSupabaseRuntimeEnabled(c);

  return {
    async get(editionId: string, year: number): Promise<WebsiteMerchVisibilityState> {
      if (!useSupabase) {
        const records = await readData<MockWebsiteMerchRecord>(MOCK_MERCH_SETTINGS_FILE);
        const found = records.find((record) => record.edition_id === editionId && record.year === year);

        return {
          visible: found?.visible === true,
          updatedAt: found?.updated_at ?? null,
          updatedBy: found?.updated_by ?? null,
        };
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_editions')
        .select('website_merch_visible, website_merch_updated_at, website_merch_updated_by')
        .eq('id', editionId)
        .eq('year', year)
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to load website merch visibility: ${error.message}`);
      }

      const row = data as EditionMerchRow | null;

      return {
        visible: row?.website_merch_visible === true,
        updatedAt: row?.website_merch_updated_at ?? null,
        updatedBy: row?.website_merch_updated_by ?? null,
      };
    },

    async setVisibility(
      editionId: string,
      year: number,
      visible: boolean,
      actorEmail: string,
    ): Promise<WebsiteMerchVisibilityState> {
      const updatedAt = new Date().toISOString();

      if (!useSupabase) {
        return updateData<MockWebsiteMerchRecord, WebsiteMerchVisibilityState>(
          MOCK_MERCH_SETTINGS_FILE,
          (records) => {
            const nextRecord: MockWebsiteMerchRecord = {
              edition_id: editionId,
              year,
              visible,
              updated_at: updatedAt,
              updated_by: actorEmail,
            };
            const index = records.findIndex((record) => record.edition_id === editionId && record.year === year);
            const data = [...records];

            if (index >= 0) data[index] = nextRecord;
            else data.push(nextRecord);

            return {
              data,
              result: {
                visible,
                updatedAt,
                updatedBy: actorEmail,
              },
            };
          },
        );
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_editions')
        .update({
          website_merch_visible: visible,
          website_merch_updated_at: updatedAt,
          website_merch_updated_by: actorEmail,
        })
        .eq('id', editionId)
        .eq('year', year)
        .select('website_merch_visible, website_merch_updated_at, website_merch_updated_by')
        .single();

      if (error) {
        throw new Error(`Unable to update website merch visibility: ${error.message}`);
      }

      const row = data as EditionMerchRow;

      return {
        visible: row.website_merch_visible === true,
        updatedAt: row.website_merch_updated_at ?? updatedAt,
        updatedBy: row.website_merch_updated_by ?? actorEmail,
      };
    },
  };
}
