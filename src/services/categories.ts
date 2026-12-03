import { supabase } from '@/lib/supabase';
import { storageService } from '@/services/storage';

export interface Category {
  id: string;
  name: string;
  slug?: string | null;
  description: string | null;
  display_order: number;
  image_url?: string | null;
  icon?: string | null;
  created_at: string;
}

export const OFFICIAL_CATEGORIES = [
  "Lodging / Hotel",
  "Artificial Intelligence",
  "Education",
  "Healthcare",
  "Finance & Insurance",
  "Transport & Logistics",
  "Information Technology",
  "Agriculture & Forestry",
  "Construction",
  "Real Estate",
  "Jewellery (Artificial)",
  "Jewellery (Original)",
  "Media & Entertainment",
  "Plastic",
  "Packaging",
  "Steel, Aluminium & Copper",
  "Electrical",
  "Electronics",
  "Skincare & Body Care",
  "Travelling",
  "Import & Export",
  "Manufacturing",
  "Wholesale & Retail",
  "Food Processing",
  "Spices & Dry Fruits",
  "Fashion",
  "Wood & Hardware",
  "Automobile",
  "Engineering Equipment"
];

// Photographic thumbnails for all 29 official industries (verified HTTP 200 images)
export const SAMPLE_CATEGORY_IMAGES: Record<string, string> = {
  "Lodging / Hotel": "https://images.unsplash.com/photo-1566073771259-6a8506099945?w=300&auto=format&fit=crop&q=80",
  "Artificial Intelligence": "https://images.unsplash.com/photo-1677442136019-21780ecad995?w=300&auto=format&fit=crop&q=80",
  "Education": "https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=300&auto=format&fit=crop&q=80",
  "Healthcare": "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=300&auto=format&fit=crop&q=80",
  "Finance & Insurance": "https://images.unsplash.com/photo-1590283603385-17ffb3a7f29f?w=300&auto=format&fit=crop&q=80",
  "Transport & Logistics": "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=300&auto=format&fit=crop&q=80",
  "Information Technology": "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=300&auto=format&fit=crop&q=80",
  "Agriculture & Forestry": "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?w=300&auto=format&fit=crop&q=80",
  "Construction": "https://images.unsplash.com/photo-1504307651254-35680f356dfd?w=300&auto=format&fit=crop&q=80",
  "Real Estate": "https://images.unsplash.com/photo-1560518883-ce09059eeffa?w=300&auto=format&fit=crop&q=80",
  "Jewellery (Artificial)": "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=300&auto=format&fit=crop&q=80",
  "Jewellery (Original)": "https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?w=300&auto=format&fit=crop&q=80",
  "Media & Entertainment": "https://images.unsplash.com/photo-1478720568477-152d9b164e26?w=300&auto=format&fit=crop&q=80",
  "Plastic": "https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?w=300&auto=format&fit=crop&q=80",
  "Packaging": "https://images.unsplash.com/photo-1607166452427-7e4477079cb9?w=300&auto=format&fit=crop&q=80",
  "Steel, Aluminium & Copper": "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=300&auto=format&fit=crop&q=80",
  "Electrical": "https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?w=300&auto=format&fit=crop&q=80",
  "Electronics": "https://images.unsplash.com/photo-1518770660439-4636190af475?w=300&auto=format&fit=crop&q=80",
  "Skincare & Body Care": "https://images.unsplash.com/photo-1556228720-195a672e8a03?w=300&auto=format&fit=crop&q=80",
  "Travelling": "https://images.unsplash.com/photo-1436491865332-7a61a109cc05?w=300&auto=format&fit=crop&q=80",
  "Import & Export": "https://images.unsplash.com/photo-1578575437130-527eed3abbec?w=300&auto=format&fit=crop&q=80",
  "Manufacturing": "https://images.unsplash.com/photo-1565043666747-69f6646db940?w=300&auto=format&fit=crop&q=80",
  "Wholesale & Retail": "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=300&auto=format&fit=crop&q=80",
  "Food Processing": "https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?w=300&auto=format&fit=crop&q=80",
  "Spices & Dry Fruits": "https://images.unsplash.com/photo-1596040033229-a9821ebd058d?w=300&auto=format&fit=crop&q=80",
  "Fashion": "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=300&auto=format&fit=crop&q=80",
  "Wood & Hardware": "https://images.unsplash.com/photo-1538688525198-9b88f6f53126?w=300&auto=format&fit=crop&q=80",
  "Automobile": "https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?w=300&auto=format&fit=crop&q=80",
  "Engineering Equipment": "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?w=300&auto=format&fit=crop&q=80",
};

const CATEGORY_IMAGE_BY_LOWER_NAME = new Map<string, string>(
  Object.entries(SAMPLE_CATEGORY_IMAGES).map(([name, url]) => [name.toLowerCase(), url])
);

export function getDefaultCategoryImageUrl(categoryName?: string | null): string | null {
  if (!categoryName) return null;
  return SAMPLE_CATEGORY_IMAGES[categoryName] || CATEGORY_IMAGE_BY_LOWER_NAME.get(categoryName.trim().toLowerCase()) || null;
}

export const FALLBACK_CATEGORIES: Category[] = OFFICIAL_CATEGORIES.map((catName, index) => ({
  id: `cat-${index + 1}`,
  name: catName,
  slug: catName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  description: `Expert consultation in ${catName}`,
  display_order: index + 1,
  image_url: SAMPLE_CATEGORY_IMAGES[catName] || null,
  icon: "Briefcase",
  created_at: new Date().toISOString()
}));

const LOCAL_STORAGE_KEY = 'foundarly_categories_store_v1';

function getLocalCategories(): Category[] {
  if (typeof window === 'undefined') return FALLBACK_CATEGORIES;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((cat: Category) => ({
          ...cat,
          image_url: cat.image_url || getDefaultCategoryImageUrl(cat.name),
        }));
      }
    }
  } catch (err) {
    console.error('Error reading local categories:', err);
  }
  return FALLBACK_CATEGORIES;
}

function saveLocalCategories(cats: Category[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cats));
  } catch (err) {
    console.error('Error saving local categories:', err);
  }
}

export const categoriesService = {
  async getAll(): Promise<Category[]> {
    let remoteData: Category[] | null = null;
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('display_order', { ascending: true });

      if (!error && data && data.length > 0) {
        remoteData = data as Category[];
      }
    } catch {
      // Remote table might not exist yet
    }

    const localList = getLocalCategories();

    if (remoteData) {
      // Merge remote data with any local image uploads or default curated visuals
      const localMap = new Map(localList.map(c => [c.id, c]));
      const localNameMap = new Map(localList.map(c => [c.name.toLowerCase(), c]));

      const merged = remoteData.map(remote => {
        const local = localMap.get(remote.id) || localNameMap.get(remote.name.toLowerCase());
        return {
          ...remote,
          slug: remote.slug || local?.slug || remote.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          image_url: remote.image_url || local?.image_url || getDefaultCategoryImageUrl(remote.name),
          icon: remote.icon || local?.icon || "Briefcase",
        };
      });
      saveLocalCategories(merged);
      return merged;
    }

    return localList;
  },

  async create(
    dataOrName: string | { name: string; slug?: string; description?: string | null; display_order?: number; image_url?: string | null; icon?: string },
    description?: string
  ): Promise<Category> {
    const payload = typeof dataOrName === 'string'
      ? {
          name: dataOrName,
          slug: dataOrName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          description: description || null,
          display_order: 100,
          image_url: null,
          icon: "Briefcase"
        }
      : {
          name: dataOrName.name,
          slug: dataOrName.slug || dataOrName.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          description: dataOrName.description || null,
          display_order: dataOrName.display_order ?? 100,
          image_url: dataOrName.image_url || null,
          icon: dataOrName.icon || "Briefcase"
        };

    let createdCategory: Category = {
      id: `cat-${Date.now()}`,
      created_at: new Date().toISOString(),
      ...payload
    };

    // Try Supabase
    try {
      const { data, error } = await (supabase as any)
        .from('categories')
        .insert(payload)
        .select()
        .single();

      if (!error && data) {
        createdCategory = data as Category;
      }
    } catch (err) {
      console.warn('Supabase categories table not accessible, saving locally:', err);
    }

    // Persist locally
    const current = getLocalCategories();
    const updated = [...current, createdCategory];
    saveLocalCategories(updated);

    return createdCategory;
  },

  async update(
    id: string,
    updates: { name?: string; slug?: string; description?: string | null; display_order?: number; image_url?: string | null; icon?: string }
  ): Promise<Category> {
    let updatedCategory: Category | null = null;

    // Try Supabase
    try {
      const { data, error } = await (supabase as any)
        .from('categories')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (!error && data) {
        updatedCategory = data as Category;
      }
    } catch (err) {
      console.warn('Supabase categories update failed, applying locally:', err);
    }

    // Persist locally
    const current = getLocalCategories();
    const index = current.findIndex(c => c.id === id || c.name.toLowerCase() === (updates.name || "").toLowerCase());
    
    if (index >= 0) {
      const existing = current[index];
      const merged: Category = {
        ...existing,
        ...updates,
      };
      current[index] = merged;
      updatedCategory = merged;
      saveLocalCategories([...current]);
    } else if (!updatedCategory) {
      const newCat: Category = {
        id,
        name: updates.name || "Unnamed Category",
        slug: updates.slug || (updates.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        description: updates.description || null,
        display_order: updates.display_order || 100,
        image_url: updates.image_url || null,
        icon: updates.icon || "Briefcase",
        created_at: new Date().toISOString()
      };
      saveLocalCategories([...current, newCat]);
      updatedCategory = newCat;
    }

    return updatedCategory!;
  },

  async delete(id: string): Promise<void> {
    try {
      await (supabase as any)
        .from('categories')
        .delete()
        .eq('id', id);
    } catch (err) {
      console.warn('Supabase category delete failed:', err);
    }

    const current = getLocalCategories();
    const filtered = current.filter(c => c.id !== id);
    saveLocalCategories(filtered);
  },

  async uploadImage(file: File, categoryId?: string): Promise<string> {
    const publicUrl = await storageService.uploadCategoryPhoto(file);
    if (categoryId) {
      await this.update(categoryId, { image_url: publicUrl });
    }
    return publicUrl;
  },

  async removeImage(id: string): Promise<Category> {
    return await this.update(id, { image_url: null });
  }
};
