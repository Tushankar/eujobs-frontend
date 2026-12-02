import mongoose from 'mongoose'
import { trackWrites } from '../../lib/writeVersions.js'

const { Schema } = mongoose

/*
 * Homepage CMS master copy and per-language cached translations.
 * Master copy (`HomepageContent`) stores only keys customized by an admin; defaults come from cms.defaults.js.
 * Each translation entry in `HomepageTranslation` stores `{ text, sourceHash, manual }`, so updating one master
 * field only re-translates that single changed field on the next request or AI sync, never the entire page.
 */
const homepageContentSchema = new Schema(
  {
    scope: { type: String, required: true, unique: true, default: 'main' },
    fields: { type: Map, of: String, default: () => new Map() },
    // 2026-11-30: the EU flag band under the public nav, linking to the EU institutions' jobs site (its words are CMS fields).
    euBanner: {
      enabled: { type: Boolean, default: true },
      url: { type: String, default: null },
    },
    // 2026-12-02: the hero's and footer's social links; a missing key falls back to SOCIAL_DEFAULTS, '' hides that icon.
    socialLinks: { facebook: String, youtube: String, instagram: String, x: String, linkedin: String },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
)

const translationEntrySchema = new Schema(
  {
    text: { type: String, required: true },
    sourceHash: { type: String, required: true },
    manual: { type: Boolean, default: false },
  },
  { _id: false },
)

const homepageTranslationSchema = new Schema(
  {
    scope: { type: String, required: true, default: 'main' },
    language: { type: String, required: true },
    fields: { type: Map, of: translationEntrySchema, default: () => new Map() },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
)

homepageTranslationSchema.index({ scope: 1, language: 1 }, { unique: true })

trackWrites(homepageContentSchema, 'HomepageContent')
trackWrites(homepageTranslationSchema, 'HomepageTranslation')

export const HomepageContent = mongoose.model('HomepageContent', homepageContentSchema)
export const HomepageTranslation = mongoose.model('HomepageTranslation', homepageTranslationSchema)
