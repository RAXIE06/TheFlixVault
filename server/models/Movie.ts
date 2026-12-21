import mongoose, { Schema, Document } from 'mongoose';
import crypto from 'crypto';

export interface IMovieBundleFile {
  quality: '480p' | '720p' | '1080p' | '4K' | string;
  language: string;
  label?: string;
  telegramChatId?: string;
  telegramMessageId?: number;
  telegramFileId?: string;
}

export interface IMovieDoc extends Document {
  id: string;
  title: string;
  tagline?: string;
  synopsis: string;
  year: number;
  duration: string;
  rating: string;
  genres: string[];
  languages: string[];
  priceSample: string;
  accessType: 'pay_per_movie';
  accessLabel: string;
  resolution: '4K HDR' | '4K IMAX' | '1080p HD';
  audio: 'Dolby Atmos' | '5.1 Surround';
  director: string;
  cast: string[];
  isFeatured: boolean;
  isEnabled: boolean;
  telegramChannelId?: string;
  /** Admin-only private delivery key (never exposed in public API responses). */
  deliveryCode: string;
  /** All quality & audio files delivered in a single ₹19 pack order. */
  bundleFiles: IMovieBundleFile[];
  protectContent: boolean;
  customPosterUrl?: string;
  posterStorageId?: string;
  posterContentType?: string;
  posterSize?: number;
  posterUpdatedAt?: Date;
  artwork: {
    bgGradient: string;
    glowColor: string;
    accentColor: string;
    motif: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

export function generateFlxDeliveryCode(): string {
  const token = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `FLX-${token}`;
}

const BundleFileSchema = new Schema<IMovieBundleFile>(
  {
    quality: { type: String, required: true, trim: true, default: '1080p' },
    language: { type: String, required: true, trim: true, default: 'Hindi + English' },
    label: { type: String, default: '', trim: true },
    telegramChatId: { type: String, default: '', trim: true },
    telegramMessageId: { type: Number },
    telegramFileId: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const MovieSchema = new Schema<IMovieDoc>(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    tagline: { type: String, default: '', trim: true },
    synopsis: { type: String, required: true, trim: true },
    year: { type: Number, required: true },
    duration: { type: String, required: true, default: '2h 00m' },
    rating: { type: String, required: true, default: 'PG-13' },
    genres: { type: [String], required: true, default: ['Sci-Fi'] },
    languages: { type: [String], default: ['Hindi', 'English'] },
    priceSample: { type: String, required: true, default: '₹19' },
    accessType: {
      type: String,
      default: 'pay_per_movie',
    },
    accessLabel: { type: String, default: 'All-in-One Pack · ₹19' },
    resolution: {
      type: String,
      enum: ['4K HDR', '4K IMAX', '1080p HD'],
      default: '4K IMAX',
    },
    audio: {
      type: String,
      enum: ['Dolby Atmos', '5.1 Surround'],
      default: 'Dolby Atmos',
    },
    director: { type: String, required: true, default: 'Director' },
    cast: { type: [String], default: [] },
    isFeatured: { type: Boolean, default: false },
    isEnabled: { type: Boolean, default: true },
    telegramChannelId: { type: String, default: '' },
    deliveryCode: {
      type: String,
      required: true,
      unique: true,
      index: true,
      default: generateFlxDeliveryCode,
    },
    bundleFiles: {
      type: [BundleFileSchema],
      default: [],
    },
    protectContent: {
      type: Boolean,
      default: true,
    },
    customPosterUrl: { type: String, default: '' },
    posterStorageId: { type: String, default: '' },
    posterContentType: { type: String, default: '' },
    posterSize: { type: Number, default: 0 },
    posterUpdatedAt: { type: Date },
    artwork: {
      bgGradient: { type: String, default: 'from-violet-950 via-purple-900 to-black' },
      glowColor: { type: String, default: '#a855f7' },
      accentColor: { type: String, default: '#c084fc' },
      motif: { type: String, default: 'nebula' },
    },
  },
  {
    timestamps: true,
  }
);

MovieSchema.pre('validate', function (next) {
  if (!this.deliveryCode || !String(this.deliveryCode).trim()) {
    this.deliveryCode = generateFlxDeliveryCode();
  }
  next();
});

export const MovieModel =
  mongoose.models.Movie || mongoose.model<IMovieDoc>('Movie', MovieSchema);
