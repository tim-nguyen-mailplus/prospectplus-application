import { z } from 'zod';

export const PartnerLocationSchema = z.object({
  internalId: z.string().min(1, 'internalId is required'),
  name: z.string().min(1, 'name is required'),
  locationType: z.string().default('Other'),
  address1: z.string().optional().default(''),
  address2: z.string().optional().default(''),
  suburb: z.string().min(1, 'suburb is required'),
  state: z.string().min(1, 'state is required'),
  postCode: z.string().min(1, 'postCode is required'),
  phone: z.string().optional().default(''),
  siteAccessCode: z.string().optional().default(''),
  lat: z.number().optional(),
  lng: z.number().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  isActive: z.boolean().optional().default(true),
  notes: z.string().optional().default(''),
});

export const UpdatePartnerLocationSchema = PartnerLocationSchema.partial();

export type PartnerLocationInput = z.infer<typeof PartnerLocationSchema>;
export type UpdatePartnerLocationInput = z.infer<typeof UpdatePartnerLocationSchema>;
