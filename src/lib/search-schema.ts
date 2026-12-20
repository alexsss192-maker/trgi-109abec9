import { z } from 'zod';
export const searchSchema=z.object({q:z.string().optional(),genre:z.string().optional(),sort:z.string().optional(),players:z.string().optional(),rating:z.string().optional(),page:z.number().optional()});
