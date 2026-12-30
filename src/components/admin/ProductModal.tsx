import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Product, CategoryConfig, CategoryType, DepartmentType, ProductOption, ProductVariant } from '../../types';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { isValidProductImageUrl, uploadImageToR2 } from '../../lib/r2Upload';
import { findInventoryMatches, type InventoryMatchResult } from '../../lib/inventoryMatch';
import { AlertTriangle, ArrowRight, Check, Globe, Layers, Link as LinkIcon, Image as ImageIcon, Plus, RefreshCw, Save, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { sanitizeRichHtml } from '../../lib/sanitizeHtml';

interface ProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  productToEdit?: Product | null;
  onSelectExistingProduct?: (product: Product) => void;
}
type VariantDraft = ProductVariant & { optionValues: Record<string, string> };
type ProductVariationSuggestion = {
  name: string;
  imageIndex: number;
  imageUrl: string;
  unit: string;
  description: string;
  options: Record<string, string>;
};
type ProductImageSuggestion = {
  name: string;
  brand: string;
  department: DepartmentType;
  category: CategoryType;
  categoryLabel: string;
  unit: string;
  packSize?: string;
  description: string;
  highlights: string[];
  seoTitle: string;
  seoDescription: string;
  seoSlug: string;
  origin: string;
  details: NonNullable<Product['details']>;
  hasVariations?: boolean;
  primaryImageIndex?: number;
  primaryImageUrl?: string;
  options?: ProductOption[];
  variations?: ProductVariationSuggestion[];
};

const MAX_AI_PHOTOS = 8;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toRichVariationHtml(text: string): string {
  const clean = text.trim();
  if (!clean) return '';
  return clean
    .split(/\n{2,}/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(paragraph => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function mergeProductOptions(existing: ProductOption[], incoming: ProductOption[]): ProductOption[] {
  const map = new Map<string, { name: string; values: string[] }>();
  const addAll = (list: ProductOption[]) => {
    for (const opt of list) {
      const name = opt.name.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const entry = map.get(key) || { name, values: [] };
      for (const rawVal of opt.values) {
        const val = rawVal.trim();
        if (val && !entry.values.some(v => v.toLowerCase() === val.toLowerCase())) {
          entry.values.push(val);
        }
      }
      if (entry.values.length > 0) map.set(key, entry);
    }
  };
  addAll(existing);
  addAll(incoming);
  return Array.from(map.values());
}

const categoriesByDepartment: Record<DepartmentType, { value: CategoryType; label: string }[]> = {
  beauty: [
    { value: 'skincare', label: 'Skincare' }, { value: 'makeup', label: 'Makeup' }, { value: 'fragrances', label: 'Fragrances' },
    { value: 'body-care', label: 'Body care' }, { value: 'beauty-tools', label: 'Beauty tools' },
  ],
  groceries: [
    { value: 'rice-grains', label: 'Rice and grains' }, { value: 'cooking-oils', label: 'Cooking oils' },
    { value: 'seasoning-spices', label: 'Seasoning and spices' }, { value: 'beverages', label: 'Drinks' },
    { value: 'snacks-sweets', label: 'Snacks and sweets' }, { value: 'household-care', label: 'Household care' },
    { value: 'daily-essentials', label: 'Daily essentials' },
  ],
};
const fieldClass = 'neu-input mt-1.5';

const RichVariationDescription: React.FC<{ value: string; onChange: (value: string) => void; label: string }> = ({ value, onChange, label }) => {
  const editorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editorRef.current) return;
    const safeValue = sanitizeRichHtml(value);
    if (editorRef.current.innerHTML !== safeValue) editorRef.current.innerHTML = safeValue;
  }, [value]);
  const run = (command: string, commandValue?: string) => { editorRef.current?.focus(); document.execCommand(command, false, commandValue); onChange(sanitizeRichHtml(editorRef.current?.innerHTML || '')); };
  const addLink = () => { const url = window.prompt('Paste the full link (https://...)'); if (url && /^https?:\/\//i.test(url)) run('createLink', url); };
  const tools: Array<[string, string, string?]> = [['B', 'bold'], ['I', 'italic'], ['U', 'underline'], ['H2', 'formatBlock', 'h2'], ['• List', 'insertUnorderedList'], ['1. List', 'insertOrderedList'], ['Link', 'link'], ['Undo', 'undo'], ['Redo', 'redo'], ['Clear', 'removeFormat']];
  return <div className="rounded-lg border border-stone-300 bg-white focus-within:border-[#B27A52] focus-within:ring-2 focus-within:ring-[#B27A52]/15"><div className="flex flex-wrap gap-1 border-b border-stone-200 bg-stone-50 p-1.5">{tools.map(([labelText, command, commandValue]) => <button key={labelText} type="button" title={labelText} onMouseDown={event => event.preventDefault()} onClick={() => command === 'link' ? addLink() : run(command, commandValue)} className="rounded px-2 py-1 text-[11px] font-bold text-stone-700 hover:bg-white hover:shadow-sm">{labelText}</button>)}</div><div ref={editorRef} contentEditable suppressContentEditableWarning role="textbox" aria-label={label} aria-multiline="true" data-placeholder="Write the details for this exact variation…" onInput={event => onChange(sanitizeRichHtml(event.currentTarget.innerHTML))} className="min-h-28 p-3 text-sm leading-6 text-stone-800 outline-none empty:before:pointer-events-none empty:before:text-stone-400 empty:before:content-[attr(data-placeholder)]" /></div>;
};

export const ProductModal: React.FC<ProductModalProps> = ({ isOpen, onClose, productToEdit, onSelectExistingProduct }) => {
  const { products, addProduct, updateProduct, brands, addBrand, deleteBrand, categories: storeCategories, addCategory, deleteCategory } = useStore();
  const { showToast } = useToast();
  const [name, setName] = useState(''); const [department, setDepartment] = useState<DepartmentType>('beauty');
  const [brand, setBrand] = useState(''); const [newBrandInput, setNewBrandInput] = useState(''); const [category, setCategory] = useState<CategoryType>('skincare');
  const [categoryLabel, setCategoryLabel] = useState(''); const [price, setPrice] = useState(0); const [wholesalePrice, setWholesalePrice] = useState<number | undefined>(); const [deliveryPrice, setDeliveryPrice] = useState<number | undefined>(); const [originalPrice, setOriginalPrice] = useState<number | undefined>();
  const [catalogOpen, setCatalogOpen] = useState(false); const [newBrandName, setNewBrandName] = useState(''); const [newCategoryId, setNewCategoryId] = useState(''); const [newCategoryName, setNewCategoryName] = useState(''); const [newCategoryImage, setNewCategoryImage] = useState('');
  const [discountBadge, setDiscountBadge] = useState(''); const [unit, setUnit] = useState(''); const [barcode, setBarcode] = useState(''); const [serialNumber, setSerialNumber] = useState(''); const [image, setImage] = useState(''); const [uploadedImages, setUploadedImages] = useState<string[]>([]); const [isDragging, setIsDragging] = useState(false); const fileInputRef = useRef<HTMLInputElement>(null);
  const [imageUrlInput, setImageUrlInput] = useState(''); const [showUrlInput, setShowUrlInput] = useState(false); const [isProcessingPhotos, setIsProcessingPhotos] = useState(false); const [isGeneratingDetails, setIsGeneratingDetails] = useState(false);
  const [qualityMode, setQualityMode] = useState<'best' | 'fast'>('best');
  const [onlineLookup, setOnlineLookup] = useState(true);
  const [aiStatusText, setAiStatusText] = useState(''); const [aiVariationNotice, setAiVariationNotice] = useState('');
  const [aiGroundingSources, setAiGroundingSources] = useState<Array<{ title: string; url: string }>>([]);
  const [serverInventoryMatches, setServerInventoryMatches] = useState<InventoryMatchResult[]>([]);
  const [dismissedMatchIds, setDismissedMatchIds] = useState<string[]>([]);
  const uploadedImagesRef = useRef<string[]>([]); const aiRequestSeqRef = useRef(0);
  const pendingMergeRef = useRef<{ targetProductId: string; images: string[]; variants: VariantDraft[]; options: ProductOption[] } | null>(null);
  const [description, setDescription] = useState(''); const [highlights, setHighlights] = useState<string[]>([]); const [badge, setBadge] = useState<Product['badge']>(); const [inStock, setInStock] = useState(true); const [isPublished, setIsPublished] = useState(true); const [stockCount, setStockCount] = useState(2);
  const [seoTitle, setSeoTitle] = useState(''); const [seoDescription, setSeoDescription] = useState(''); const [seoSlug, setSeoSlug] = useState('');
  const [options, setOptions] = useState<ProductOption[]>([]); const [variants, setVariants] = useState<VariantDraft[]>([]); const [origin, setOrigin] = useState(''); const [howToUse, setHowToUse] = useState(''); const [ingredients, setIngredients] = useState(''); const [benefits, setBenefits] = useState(''); const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    uploadedImagesRef.current = uploadedImages;
  }, [uploadedImages]);

  useEffect(() => {
    if (!isOpen) return;
    aiRequestSeqRef.current += 1;
    setAiStatusText('');
    setAiVariationNotice('');
    setAiGroundingSources([]);
    setServerInventoryMatches([]);
    setDismissedMatchIds([]);
    if (productToEdit) {
      const product = productToEdit;
      const baseImages = product.images?.length ? product.images : product.image ? [product.image] : [];
      const baseVariants: VariantDraft[] = (product.variants || []).map(variant => ({
        ...variant,
        description: variant.description || '',
        optionValues: variant.options || {},
      }));
      let mergedImages = baseImages;
      let mergedOptions = product.options || [];
      let mergedVariants = baseVariants;

      const pendingMerge = pendingMergeRef.current;
      if (pendingMerge && pendingMerge.targetProductId === product.id) {
        pendingMergeRef.current = null;
        mergedImages = Array.from(new Set([...baseImages, ...pendingMerge.images]));
        const existingImgSet = new Set(baseVariants.map(v => v.image).filter(Boolean));
        const existingNameSet = new Set(baseVariants.map(v => v.name.trim().toLowerCase()));
        const additions = pendingMerge.variants
          .filter(v => !(v.image && existingImgSet.has(v.image)) && !existingNameSet.has(v.name.trim().toLowerCase()))
          .map(v => ({
            ...v,
            price: v.price > 0 ? v.price : product.price,
          }));
        if (additions.length > 0) {
          mergedVariants = [...baseVariants, ...additions];
          mergedOptions = mergeProductOptions(mergedOptions, pendingMerge.options);
          setAiVariationNotice(`Merged ${additions.length} new variation${additions.length === 1 ? '' : 's'} into "${product.name}". Review prices and stock, then save.`);
        }
      }

      uploadedImagesRef.current = mergedImages;
      setName(product.name); setDepartment(product.department || 'beauty'); setBrand(product.brand); setCategory(product.category); setCategoryLabel(product.categoryLabel || ''); setSeoTitle(product.seoTitle || ''); setSeoDescription(product.seoDescription || ''); setSeoSlug(product.seoSlug || ''); setPrice(product.price); setWholesalePrice(product.wholesalePrice); setDeliveryPrice(product.deliveryPrice); setOriginalPrice(product.originalPrice); setDiscountBadge(product.discountBadge || ''); setUnit(product.unit || ''); setBarcode(product.barcode || ''); setSerialNumber(product.serialNumber || ''); setImage(product.image || mergedImages[0] || ''); setUploadedImages(mergedImages); setDescription(product.description); setHighlights(product.highlights || []); setBadge(product.badge); setInStock(product.inStock); setIsPublished(product.isPublished !== false); setStockCount(product.stockCount || 0); setOptions(mergedOptions); setVariants(mergedVariants); setOrigin(product.origin || ''); setHowToUse(product.details?.howToUse || ''); setIngredients(product.details?.ingredients || ''); setBenefits(product.details?.benefits || ''); setIsGeneratingDetails(false);
    } else {
      pendingMergeRef.current = null;
      uploadedImagesRef.current = [];
      setName(''); setDepartment('beauty'); setBrand(''); setNewBrandInput(''); setNewBrandName(''); setCategory('skincare'); setCategoryLabel(''); setSeoTitle(''); setSeoDescription(''); setSeoSlug(''); setPrice(0); setWholesalePrice(undefined); setDeliveryPrice(undefined); setOriginalPrice(undefined); setDiscountBadge(''); setUnit(''); setBarcode(''); setSerialNumber(''); setImage(''); setUploadedImages([]); setDescription(''); setHighlights([]); setBadge(undefined); setInStock(true); setIsPublished(true); setStockCount(2); setOptions([]); setVariants([]); setOrigin(''); setHowToUse(''); setIngredients(''); setBenefits(''); setIsGeneratingDetails(false);
    }
  }, [isOpen, productToEdit, brands]);

  const variantStockTotal = variants.reduce((total, variant) => total + Math.max(0, Number(variant.stockCount ?? 0) || 0), 0);
  const usesVariations = variants.length > 0;

  const activeInventoryMatches = useMemo(() => {
    const resolvedBrand = brand === '__NEW__' ? newBrandInput.trim() : brand;
    const localMatches = name.trim().length >= 3
      ? findInventoryMatches(
          {
            name,
            brand: resolvedBrand,
            unit,
            category,
            variations: variants.map(v => ({ name: v.name })),
          },
          products,
          { excludeProductId: productToEdit?.id, limit: 3 },
        )
      : [];

    const byId = new Map<string, InventoryMatchResult>();
    for (const match of [...serverInventoryMatches, ...localMatches]) {
      if (match.productId === productToEdit?.id) continue;
      if (dismissedMatchIds.includes(match.productId)) continue;
      const existing = byId.get(match.productId);
      if (!existing || match.score > existing.score) {
        byId.set(match.productId, match);
      }
    }
    return Array.from(byId.values()).sort((a, b) => b.score - a.score).slice(0, 2);
  }, [brand, newBrandInput, name, unit, category, variants, products, productToEdit?.id, serverInventoryMatches, dismissedMatchIds]);

  const switchToExistingInventoryProduct = (match: InventoryMatchResult, mergeCurrentDraft: boolean) => {
    const targetProduct = products.find(p => p.id === match.productId);
    if (!targetProduct || !onSelectExistingProduct) return;
    if (mergeCurrentDraft) {
      pendingMergeRef.current = {
        targetProductId: targetProduct.id,
        images: uploadedImagesRef.current,
        variants,
        options,
      };
    } else {
      pendingMergeRef.current = null;
    }
    onSelectExistingProduct(targetProduct);
    showToast(
      mergeCurrentDraft
        ? `Opened "${targetProduct.name}" with your newly uploaded photos & variations`
        : `Opened existing product "${targetProduct.name}" for editing`,
    );
  };

  useEffect(() => {
    if (!usesVariations) return;
    setStockCount(variantStockTotal);
    setInStock(variantStockTotal > 0);
  }, [usesVariations, variantStockTotal]);

  if (!isOpen) return null;

  const analyzePhotosWithAI = async (
    targetUrls: string[],
    mode: 'full' | 'variations-only' = 'full',
    newlyAddedUrls?: string[],
    silentOnNoVariations = false,
  ) => {
    const cleanUrls = Array.from(new Set(targetUrls.filter(Boolean))).slice(0, MAX_AI_PHOTOS);
    if (!cleanUrls.length) return;

    const requestId = ++aiRequestSeqRef.current;
    setIsGeneratingDetails(true);
    setAiStatusText(
      cleanUrls.length > 1
        ? `AI (${qualityMode === 'best' ? 'Best Accuracy' : 'Fast'}${onlineLookup ? ' + Web Verify' : ''}) is inspecting ${cleanUrls.length} photos to fill details, detect variations & check inventory…`
        : `AI (${qualityMode === 'best' ? 'Best Accuracy' : 'Fast'}${onlineLookup ? ' + Web Verify' : ''}) is reading product details${onlineLookup ? ', verifying online' : ''} & checking inventory…`,
    );

    try {
      const knownBrands = brands.slice(0, 80);
      const basePayload = {
        knownBrands,
        qualityMode,
        onlineLookup,
        ...(productToEdit?.id ? { excludeProductId: productToEdit.id } : {}),
      };
      const payload = cleanUrls.length === 1
        ? { ...basePayload, imageUrl: cleanUrls[0] }
        : { ...basePayload, imageUrls: cleanUrls };
      const response = await api.post<{
        details: ProductImageSuggestion;
        inventoryMatches?: InventoryMatchResult[];
        grounding?: { searched: boolean; queries: string[]; sources: Array<{ title: string; url: string }> };
      }>('/product-ai', payload);
      if (aiRequestSeqRef.current !== requestId) return;

      const suggestion = response.details;
      if (!suggestion?.name?.trim()) throw new Error('Could not read the product name. Please enter it manually.');
      setServerInventoryMatches(response.inventoryMatches || []);
      setAiGroundingSources(response.grounding?.sources || []);
      setDismissedMatchIds([]);

      if (mode === 'full') {
        setName(suggestion.name);
        setDepartment(suggestion.department);
        setCategory(suggestion.category);
        setCategoryLabel(suggestion.categoryLabel);
        setUnit(suggestion.unit);
        setDescription(suggestion.description);
        setHighlights(suggestion.highlights);
        setSeoTitle(suggestion.seoTitle);
        setSeoDescription(suggestion.seoDescription);
        setSeoSlug(suggestion.seoSlug);
        setOrigin(suggestion.origin);
        setHowToUse(suggestion.details.howToUse || '');
        setIngredients(suggestion.details.ingredients || '');
        setBenefits(suggestion.details.benefits || '');

        if (suggestion.brand) {
          const existingBrand = brands.find(value => value.toLowerCase() === suggestion.brand.toLowerCase());
          if (existingBrand) {
            setBrand(existingBrand);
            setNewBrandName('');
            setNewBrandInput('');
          } else {
            setBrand('__NEW__');
            setNewBrandName(suggestion.brand);
            setNewBrandInput(suggestion.brand);
          }
        } else {
          setBrand('');
          setNewBrandName('');
          setNewBrandInput('');
        }

        if (suggestion.primaryImageUrl && cleanUrls.includes(suggestion.primaryImageUrl)) {
          setImage(suggestion.primaryImageUrl);
        }
      } else {
        // Non-destructively fill only missing SEO/reference fields when enriching an existing product.
        if (!seoTitle.trim() && suggestion.seoTitle) setSeoTitle(suggestion.seoTitle);
        if (!seoDescription.trim() && suggestion.seoDescription) setSeoDescription(suggestion.seoDescription);
        if (!seoSlug.trim() && suggestion.seoSlug) setSeoSlug(suggestion.seoSlug);
        if (!howToUse.trim() && suggestion.details.howToUse) setHowToUse(suggestion.details.howToUse);
        if (!ingredients.trim() && suggestion.details.ingredients) setIngredients(suggestion.details.ingredients);
        if (!benefits.trim() && suggestion.details.benefits) setBenefits(suggestion.details.benefits);
      }

      const detectedVariations = suggestion.hasVariations && suggestion.variations?.length
        ? suggestion.variations
        : [];

      if (detectedVariations.length >= 2) {
        const defaultStock = Math.max(0, stockCount || 0);
        const existingByImage = new Map<string, VariantDraft>();
        const existingByName = new Map<string, VariantDraft>();
        variants.forEach(variant => {
          if (variant.image) existingByImage.set(variant.image, variant);
          if (variant.name.trim()) existingByName.set(variant.name.trim().toLowerCase(), variant);
        });

        const toVariantDraft = (variation: ProductVariationSuggestion, index: number, matched?: VariantDraft): VariantDraft => ({
          id: matched?.id || `variant-${Date.now()}-${index}`,
          name: variation.name,
          price: matched?.price ?? (price || 0),
          wholesalePrice: matched?.wholesalePrice,
          originalPrice: matched?.originalPrice,
          inStock: matched ? Boolean((matched.stockCount ?? 0) > 0) : defaultStock > 0,
          stockCount: matched ? (matched.stockCount ?? 0) : defaultStock,
          image: variation.imageUrl || matched?.image || cleanUrls[0] || '',
          description: matched?.description?.replace(/<[^>]*>/g, '').trim()
            ? matched.description!
            : toRichVariationHtml(variation.description),
          barcode: matched?.barcode,
          serialNumber: matched?.serialNumber,
          optionValues: Object.keys(variation.options || {}).length ? variation.options : (matched?.optionValues || {}),
        });

        if (mode === 'full' || variants.length === 0) {
          const nextVariants = detectedVariations.map((variation, index) => {
            const matched = existingByImage.get(variation.imageUrl) || existingByName.get(variation.name.trim().toLowerCase());
            return toVariantDraft(variation, index, matched);
          });
          setOptions(suggestion.options || []);
          setVariants(nextVariants);
          setAiVariationNotice(
            `AI detected ${nextVariants.length} distinct variations across your uploaded photos. Review each variation name, price, and stock below.`,
          );
          showToast(
            mode === 'full'
              ? `Detected ${nextVariants.length} product variations and filled details. Review prices and stock before saving.`
              : `Added ${nextVariants.length} variations from your photos. Review prices and stock before saving.`,
          );
        } else {
          const newSet = newlyAddedUrls?.length ? new Set(newlyAddedUrls) : null;
          const newVariations = detectedVariations.filter(variation => {
            const alreadyMatched = existingByImage.has(variation.imageUrl)
              || existingByName.has(variation.name.trim().toLowerCase());
            if (alreadyMatched) return false;
            return newSet ? newSet.has(variation.imageUrl) || !variants.some(v => v.image === variation.imageUrl) : true;
          });

          if (newVariations.length > 0) {
            const appended = newVariations.map((variation, index) =>
              toVariantDraft(variation, variants.length + index),
            );
            setVariants(previous => [...previous, ...appended]);
            setOptions(previous => mergeProductOptions(previous, suggestion.options || []));
            setAiVariationNotice(
              `AI detected and added ${appended.length} new variation${appended.length === 1 ? '' : 's'} from your newly uploaded photos.`,
            );
            showToast(
              `Added ${appended.length} new variation${appended.length === 1 ? '' : 's'} from your photos. Review prices and stock before saving.`,
            );
          } else if (!silentOnNoVariations) {
            showToast('All uploaded photos already match your existing variations.');
          }
        }
      } else {
        setAiVariationNotice('');
        if (mode === 'full') {
          showToast(
            cleanUrls.length > 1
              ? 'Photos look like multiple views of the same product. Details filled — review and enter the price.'
              : 'Details filled from photo. Review them and enter the price.',
          );
        } else if (!silentOnNoVariations) {
          showToast('These photos appear to show the same product — no separate variations detected.');
        }
      }
    } catch (error: any) {
      if (aiRequestSeqRef.current !== requestId) return;
      showToast(error?.data?.error || error?.message || 'Could not read this photo. You can enter the details manually.');
    } finally {
      if (aiRequestSeqRef.current === requestId) {
        setIsGeneratingDetails(false);
        setAiStatusText('');
      }
    }
  };

  const processFiles = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter(file => ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) && file.size <= 10 * 1024 * 1024);
    if (!valid.length) {
      showToast('Please choose JPG, PNG, WEBP, or GIF images under 10MB.');
      return;
    }
    setIsProcessingPhotos(true);
    try {
      const adminToken = localStorage.getItem('admin_auth_token');
      if (!adminToken) throw new Error('Administrator session required. Please sign in again.');
      const images = await Promise.all(
        valid.map(file => uploadImageToR2(file, adminToken))
      );
      const nextImages = Array.from(new Set([...uploadedImagesRef.current, ...images]));
      uploadedImagesRef.current = nextImages;
      setUploadedImages(nextImages);
      setImage(previous => previous || images[0]);
      showToast(valid.length === 1 ? 'Photo uploaded' : `${valid.length} photos uploaded`);
      if (!productToEdit && nextImages.length > 0) {
        await analyzePhotosWithAI(nextImages, 'full');
      } else if (productToEdit && nextImages.length >= 2) {
        await analyzePhotosWithAI(nextImages, 'variations-only', images, true);
      }
    } catch (error: any) {
      showToast(error?.message || 'Could not upload photos. Please try again.');
    } finally {
      setIsProcessingPhotos(false);
    }
  };

  const addImageUrl = () => {
    const url = imageUrlInput.trim();
    if (!url) return;
    if (!isValidProductImageUrl(url)) {
      showToast('Use a public Cloudflare R2 or Supabase Storage image URL (https://).');
      return;
    }
    const nextImages = Array.from(new Set([...uploadedImagesRef.current, url]));
    uploadedImagesRef.current = nextImages;
    setUploadedImages(nextImages);
    setImage(previous => previous || url);
    setImageUrlInput('');
    setShowUrlInput(false);
    showToast('Photo added');
    if (!productToEdit) {
      void analyzePhotosWithAI(nextImages, 'full');
    } else if (nextImages.length >= 2) {
      void analyzePhotosWithAI(nextImages, 'variations-only', [url], true);
    }
  };

  const removeImage = (index: number) => {
    const removedUrl = uploadedImagesRef.current[index];
    const next = uploadedImagesRef.current.filter((_, itemIndex) => itemIndex !== index);
    uploadedImagesRef.current = next;
    setUploadedImages(next);
    if (image === removedUrl) {
      setImage(next[0] || '');
    }
    showToast('Photo removed');
  };
  const addOption = () => setOptions(previous => [...previous, { name: '', values: [] }]);
  const addPresetOption = (optionName: string, values: string[]) => { if (!options.some(option => option.name.toLowerCase() === optionName.toLowerCase())) setOptions(previous => [...previous, { name: optionName, values }]); };
  const unusedCategoryIds = categoriesByDepartment[department].filter(item => !storeCategories.some(existing => existing.id === item.value));
  const readCategoryImage = (file: File) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.onerror = reject; reader.readAsDataURL(file); });
  const createBrand = async () => { const value = newBrandName.trim(); if (!value) return; await addBrand(value); setBrand(value); setNewBrandName(''); showToast(`Added brand: ${value}`); };
  const removeSelectedBrand = async () => { if (!brand || !window.confirm(`Remove ${brand} from the brand list?`)) return; await deleteBrand(brand); setBrand(brands.find(value => value !== brand) || ''); showToast(`Removed brand: ${brand}`); };
  const createCategory = async () => {
    if (!newCategoryId || !newCategoryName.trim() || !newCategoryImage) { showToast('Choose a category, name, and image first'); return; }
    const item = categoriesByDepartment[department].find(value => value.value === newCategoryId);
    if (!item) return;
    const categoryData: CategoryConfig = { id: item.value, slug: newCategoryId, name: newCategoryName.trim(), department, image: newCategoryImage, description: `${newCategoryName.trim()} products`, isActive: true };
    await addCategory(categoryData); setCategory(item.value); setNewCategoryId(''); setNewCategoryName(''); setNewCategoryImage(''); showToast(`Added category: ${categoryData.name}`);
  };
  const removeSelectedCategory = async () => { const selected = storeCategories.find(item => item.id === category); if (!selected || !window.confirm(`Remove ${selected.name} from the category list?`)) return; await deleteCategory(selected.id); setCategory(categoriesByDepartment[department].find(item => item.value !== selected.id)?.value || 'skincare'); showToast(`Removed category: ${selected.name}`); };
  const generateVariants = () => {
    const validOptions = options.filter(option => option.name.trim() && option.values.length);
    if (!validOptions.length) {
      showToast('Add an option and its values first');
      return;
    }
    const combinations = validOptions.reduce<Record<string, string>[]>(
      (result, option) => result.flatMap(existing => option.values.map(value => ({ ...existing, [option.name]: value }))),
      [{}]
    );
    if (variants.length && !window.confirm('Regenerating updates the list of combinations. Matching variations keep their price, stock, and photo; variations that no longer match will be removed. Continue?')) return;
    const optionKey = (values: Record<string, string>) => Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}:${value}`).join('|');
    const existingByOption = new Map(variants.map(variant => [optionKey(variant.optionValues || {}), variant]));
    setVariants(combinations.map((optionValues, index) => {
      const existing = existingByOption.get(optionKey(optionValues));
      if (existing) return { ...existing, optionValues };
      return {
        id: `variant-${Date.now()}-${index}`,
        name: Object.values(optionValues).join(' / '),
        price,
        inStock: stockCount > 0,
        stockCount: Math.max(0, stockCount || 0),
        image: uploadedImages[index] || uploadedImages[0] || image || '',
        description: '',
        optionValues,
      };
    }));
    showToast(`${combinations.length} variations ready. Review each price, stock, and photo before saving.`);
  };

  const addManualVariant = () => {
    setVariants(previous => [
      ...previous,
      {
        id: `variant-${Date.now()}-${previous.length}`,
        name: `Variation ${previous.length + 1}`,
        price: price || 0,
        inStock: true,
        stockCount: stockCount || 0,
        image: uploadedImages[previous.length] || uploadedImages[0] || image || '',
        description: '',
        optionValues: {},
      },
    ]);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) { showToast('Enter a product name'); return; }
    if (!image && !uploadedImages.length) { showToast('Upload at least one product photo'); return; }
    if (price <= 0) { showToast('Enter a selling price'); return; }
    if (options.some(option => !option.name.trim() || !option.values.length)) { showToast('Complete or remove each product option'); return; }
    if (options.length && !variants.length) { showToast('Click "Create combinations" to generate your variations'); return; }
    if (variants.some(variant => !variant.description?.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim())) { showToast('Write a description for every variation before saving'); return; }
    const scanCodes = [barcode.trim(), serialNumber.trim(), ...variants.flatMap(variant => [variant.barcode?.trim() || '', variant.serialNumber?.trim() || ''])].filter(Boolean);
    if (new Set(scanCodes).size !== scanCodes.length) { showToast('Each barcode or serial number must be unique'); return; }

    const primaryImage = image || uploadedImages[0];
    const finalImages = uploadedImages.length
      ? [primaryImage, ...uploadedImages.filter(img => img !== primaryImage)]
      : [primaryImage];
    const cleanOptions = options.filter(option => option.name.trim() && option.values.length);
    const finalBrand = brand === '__NEW__' ? newBrandInput.trim() : brand;
    const payload = {
      name: name.trim(),
      brand: finalBrand || 'Unbranded',
      department,
      category,
      categoryLabel: categoryLabel.trim() || 'Retail Item',
      price,
      wholesalePrice: wholesalePrice || undefined,
      ...(deliveryPrice === undefined ? {} : { deliveryPrice }),
      originalPrice: originalPrice || undefined,
      discountBadge: discountBadge.trim() || undefined,
      unit: unit.trim() || 'Standard Pack',
      barcode: barcode.trim() || undefined,
      serialNumber: serialNumber.trim() || undefined,
      seoTitle: seoTitle.trim() || undefined,
      seoDescription: seoDescription.trim() || undefined,
      seoSlug: seoSlug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || undefined,
      image: primaryImage,
      images: finalImages,
      description: description.trim(),
      highlights: highlights.length ? highlights : ['Original and authentic', 'Quality inspected'],
      badge: badge || undefined,
      inStock: usesVariations ? variantStockTotal > 0 : inStock,
      isPublished,
      stockCount: usesVariations ? variantStockTotal : stockCount,
      options: cleanOptions,
      variants: variants.map(({ optionValues, ...variant }) => {
        const suppliedStock = Number(variant.stockCount);
        const normalizedStock = Number.isFinite(suppliedStock) ? Math.max(0, Math.floor(suppliedStock)) : Math.max(0, stockCount);
        return {
          ...variant,
          name: variant.name.trim() || Object.values(optionValues).filter(Boolean).join(' / ') || 'Variation',
          options: optionValues,
          price: Number(variant.price) || price,
          stockCount: normalizedStock,
          inStock: normalizedStock > 0,
          image: variant.image || primaryImage,
          description: sanitizeRichHtml(variant.description || '').trim(),
          barcode: variant.barcode?.trim() || undefined,
          serialNumber: variant.serialNumber?.trim() || undefined,
        };
      }),
      origin: origin.trim(),
      rating: productToEdit?.rating || 5,
      reviewCount: productToEdit?.reviewCount || 0,
      details: {
        howToUse: howToUse.trim(),
        ingredients: ingredients.trim(),
        benefits: benefits.trim(),
      },
    };
    setIsSaving(true);
    try {
      if (productToEdit) {
        await updateProduct(productToEdit.id, payload);
        showToast(`Updated ${name}`);
      } else {
        await addProduct(payload);
        showToast(`Added ${name}`);
      }
      onClose();
    } catch (err: any) {
      const errMsg = err?.data?.error || err?.message || 'Could not save the product. Please check the details and try again.';
      showToast(errMsg);
    } finally {
      setIsSaving(false);
    }
  };
  const categories = Array.from(new Map([
    ...categoriesByDepartment[department],
    ...storeCategories
      .filter(item => item.department === department)
      .map(item => ({ value: item.id, label: item.name })),
  ].map(item => [item.value, item])).values());
  return (
    <div className="admin-product-modal fixed inset-0 z-50 overflow-y-auto bg-[#1e1719]/65 p-3 font-sans backdrop-blur-sm sm:p-6"><div className="mx-auto flex min-h-full max-w-4xl items-center justify-center"><div className="flex max-h-[94vh] w-full flex-col overflow-hidden clay-modal text-stone-900 dark:text-stone-100" onClick={event => event.stopPropagation()}>
      <header className="flex items-start justify-between border-b border-stone-200/60 dark:border-white/5 px-5 py-5 sm:px-7"><div><div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full neu-sunken-sm text-[10px] font-bold uppercase tracking-[0.16em] text-[#B27A52] dark:text-[#d49970] mb-1.5"><span className="w-1.5 h-1.5 rounded-full bg-[#B27A52] animate-pulse" />Products</div><h2 className="text-2xl font-bold font-serif tracking-tight text-stone-900 dark:text-stone-100">{productToEdit ? 'Edit product' : 'Add a product'}</h2><p className="mt-1 text-sm text-stone-500 dark:text-stone-400">Enter product details, prices, stock, and photos.</p></div><button type="button" onClick={onClose} disabled={isSaving} aria-label="Close" className="clay-card-sm p-2 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"><X className="h-5 w-5" /></button></header>
      <form onSubmit={handleSubmit} className="flex-1 space-y-6 overflow-y-auto px-5 py-6 text-sm sm:px-7">
        {/* 1. Basic Product Info */}
        <section className="space-y-4">
          <label className="block font-bold text-stone-800">
            Product name <span className="text-rose-600">*</span>
            <input required value={name} onChange={event => setName(event.target.value)} placeholder="Example: Hydrating Face Cream" className={`${fieldClass} text-base`} />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="font-bold text-stone-800">
                Brand
                <select value={brand} onChange={event => setBrand(event.target.value)} className={`${fieldClass} font-normal`}>
                  <option value="">Select a brand</option>
                  {brands.map(value => <option key={value} value={value}>{value}</option>)}
                  <option value="__NEW__">Add a new brand</option>
                </select>
              </label>
              <div className="mt-2 flex gap-2">
                <input value={newBrandName} onChange={event => setNewBrandName(event.target.value)} placeholder="New brand name" className={`${fieldClass} mt-0 font-normal`} />
                <button type="button" onClick={() => void createBrand()} className="shrink-0 rounded-lg bg-stone-900 px-3 text-xs font-bold text-white">Add</button>
              </div>
              <button type="button" onClick={() => void removeSelectedBrand()} className="mt-1 text-xs text-rose-600 hover:underline">Delete selected brand</button>
            </div>

            <label className="font-bold text-stone-800">
              Pack size / Default unit
              <input value={unit} onChange={event => setUnit(event.target.value)} placeholder="Example: 30ml, 500g, 1 piece" className={`${fieldClass} font-normal`} />
            </label>
          </div>
          <label className="block font-bold text-stone-800">
            Product barcode <span className="font-normal text-stone-400">(optional — for POS scanning)</span>
            <input value={barcode} onChange={event => setBarcode(event.target.value)} inputMode="numeric" placeholder="Scan or type the barcode on this product" className={`${fieldClass} font-normal`} />
          </label>
          <label className="block font-bold text-stone-800">
            Product serial number <span className="font-normal text-stone-400">(optional — also works in POS)</span>
            <input value={serialNumber} onChange={event => setSerialNumber(event.target.value)} placeholder="Scan or type the supplier/manufacturer serial number" className={`${fieldClass} font-normal`} />
          </label>

          <div>
            <p className="font-bold text-stone-800">Where should it appear?</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setDepartment('beauty'); setCategory('skincare'); }} className={`rounded-lg border px-3 py-2.5 text-left font-semibold ${department === 'beauty' ? 'border-[#B27A52] bg-[#fbf3ec] text-[#6B3B2E]' : 'border-stone-300 bg-white text-stone-600'}`}>Beauty</button>
              <button type="button" onClick={() => { setDepartment('groceries'); setCategory('rice-grains'); }} className={`rounded-lg border px-3 py-2.5 text-left font-semibold ${department === 'groceries' ? 'border-[#B27A52] bg-[#fbf3ec] text-[#6B3B2E]' : 'border-stone-300 bg-white text-stone-600'}`}>Groceries</button>
            </div>
            <button type="button" onClick={() => setCatalogOpen(!catalogOpen)} className="mt-2 text-xs font-bold text-[#8A3D52] hover:underline">{catalogOpen ? 'Hide' : 'Manage'} categories</button>
            {catalogOpen && (
              <div className="mt-3 space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <select value={newCategoryId} onChange={event => setNewCategoryId(event.target.value)} className="rounded-lg border border-stone-300 bg-white px-2 py-2 text-xs">
                    <option value="">Choose a category to add</option>
                    {unusedCategoryIds.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                  <input value={newCategoryName} onChange={event => setNewCategoryName(event.target.value)} placeholder="Category name" className="rounded-lg border border-stone-300 px-2 py-2 text-xs" />
                </div>
                <div className="flex gap-2">
                  <input type="file" accept="image/*" onChange={event => { const file = event.target.files?.[0]; if (file) void readCategoryImage(file).then(setNewCategoryImage); }} className="min-w-0 flex-1 text-xs" />
                  <button type="button" onClick={() => void createCategory()} className="rounded-lg bg-stone-900 px-3 py-2 text-xs font-bold text-white">Create</button>
                </div>
                {newCategoryImage && <img src={newCategoryImage} alt="New category preview" className="h-14 w-14 rounded object-cover" />}
                <button type="button" onClick={() => void removeSelectedCategory()} className="text-xs text-rose-600 hover:underline">Delete selected category</button>
              </div>
            )}
          </div>
        </section>

        {/* 2. Search Engine Optimisation */}
        <section className="border-t border-stone-200 pt-6">
          <h3 className="text-lg font-bold text-stone-900">Search Engine Optimisation</h3>
          <p className="mt-1 text-xs text-stone-500">Optional settings that improve how this product appears in search engines.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="font-bold text-stone-800">
              SEO title <span className="font-normal text-stone-400">({seoTitle.length}/70)</span>
              <input value={seoTitle} onChange={event => setSeoTitle(event.target.value)} maxLength={70} placeholder="Example: Hydrating Face Cream for Dry Skin" className={`${fieldClass} font-normal`} />
            </label>
            <label className="font-bold text-stone-800">
              SEO slug
              <input value={seoSlug} onChange={event => setSeoSlug(event.target.value)} maxLength={160} placeholder="hydrating-face-cream" className={`${fieldClass} font-normal`} />
            </label>
          </div>
          <label className="mt-4 block font-bold text-stone-800">
            SEO description <span className="font-normal text-stone-400">({seoDescription.length}/160)</span>
            <textarea value={seoDescription} onChange={event => setSeoDescription(event.target.value)} maxLength={160} rows={3} placeholder="Write a clear summary for search results..." className={`${fieldClass} font-normal`} />
          </label>
        </section>

        {/* 3. Product Photos & Multi-Image Gallery */}
        <section className="border-t border-stone-200 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <div className="flex items-center gap-2">
                <ImageIcon className="h-5 w-5 text-[#B27A52]" />
                <h3 className="text-lg font-bold text-stone-900">
                  Product Photos & Media <span className="text-rose-600">*</span>
                </h3>
                {uploadedImages.length > 0 && (
                  <span className="rounded-full bg-[#fbf3ec] px-2.5 py-0.5 text-xs font-bold text-[#B27A52] border border-[#B27A52]/30">
                    {uploadedImages.length} {uploadedImages.length === 1 ? 'photo' : 'photos'} added
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-stone-500">
                Upload product photos to fill in details automatically. When multiple distinct product photos are uploaded, AI detects and adds them as variations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-100 p-0.5 text-[11px] font-bold" title="Choose AI analysis mode">
                <button
                  type="button"
                  onClick={() => setQualityMode('best')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    qualityMode === 'best'
                      ? 'bg-white text-[#176b84] shadow-xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  Best Accuracy
                </button>
                <button
                  type="button"
                  onClick={() => setQualityMode('fast')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    qualityMode === 'fast'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  Fast
                </button>
              </div>
              <button
                type="button"
                onClick={() => setOnlineLookup(prev => !prev)}
                aria-pressed={onlineLookup}
                title="Look up official ingredients, usage directions, and details online via Google Search"
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                  onlineLookup
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-stone-200 bg-white text-stone-500 hover:text-stone-800'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                {onlineLookup ? 'Web Verify: On' : 'Web Verify: Off'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessingPhotos}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E1719] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#33282C] transition shadow-xs"
              >
                <Plus className="h-4 w-4" /> Add Photos
              </button>
              <button
                type="button"
                onClick={() => setShowUrlInput(!showUrlInput)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-700 hover:bg-stone-50 transition"
              >
                <LinkIcon className="h-3.5 w-3.5" /> Paste Image Link
              </button>
              {uploadedImages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void analyzePhotosWithAI(uploadedImages, productToEdit ? 'variations-only' : 'full')}
                  disabled={isGeneratingDetails || isProcessingPhotos}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#248da0]/30 bg-[#e6f3f5] px-3 py-2 text-xs font-bold text-[#176b84] transition hover:bg-[#d9edf0] disabled:opacity-60"
                >
                  {isGeneratingDetails ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {isGeneratingDetails
                    ? (uploadedImages.length > 1 ? 'Analyzing photos…' : 'Reading photo…')
                    : productToEdit
                      ? 'Detect variations with AI'
                      : (uploadedImages.length > 1 ? 'Analyze photos & variations' : 'Fill details from photo')}
                </button>
              )}
            </div>
          </div>

          {/* Hidden File Input with multiple enabled */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            className="sr-only"
            onChange={event => {
              if (event.target.files && event.target.files.length > 0) {
                void processFiles(event.target.files);
                event.target.value = ''; // Always clear so subsequent selections work flawlessly
              }
            }}
          />

          {/* Optional URL Input Bar */}
          {showUrlInput && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
              <input
                type="url"
                value={imageUrlInput}
                onChange={e => setImageUrlInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addImageUrl(); } }}
                placeholder="Paste direct image link (https://...)"
                className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium focus:border-[#B27A52] outline-none"
              />
              <button
                type="button"
                onClick={addImageUrl}
                className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-bold text-white hover:bg-stone-800"
              >
                Add Link
              </button>
              <button
                type="button"
                onClick={() => { setShowUrlInput(false); setImageUrlInput(''); }}
                className="rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Dropzone area if no photos uploaded yet */}
          {uploadedImages.length === 0 ? (
            <div
              onDragOver={event => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={event => {
                event.preventDefault();
                setIsDragging(false);
                if (event.dataTransfer.files) void processFiles(event.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition ${
                isDragging ? 'border-[#B27A52] bg-[#fbf3ec]' : 'border-stone-300 bg-stone-50/70 hover:border-[#B27A52] hover:bg-stone-50'
              }`}
            >
              <div className="rounded-full bg-stone-100 p-3 shadow-xs">
                <Upload className="h-7 w-7 text-[#B27A52]" />
              </div>
              <p className="mt-3 text-sm font-bold text-stone-800">
                Click here or drag & drop multiple product photos
              </p>
              <p className="mt-1 text-xs text-stone-500">
                You can select multiple photos at once. Supported formats: JPG, PNG, WEBP, GIF (up to 10MB each)
              </p>
              <button
                type="button"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1E1719] px-4 py-2 text-xs font-bold text-white shadow-xs"
              >
                <Plus className="h-4 w-4" /> Browse Photos
              </button>
            </div>
          ) : (
            /* Uploaded Photo Cards Grid */
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {uploadedImages.map((url, index) => {
                  const isMain = (image === url) || (!image && index === 0);
                  return (
                    <div
                      key={index}
                      className={`group relative flex flex-col overflow-hidden rounded-xl border-2 bg-white transition-all shadow-xs ${
                        isMain
                          ? 'border-[#B27A52] ring-2 ring-[#B27A52]/25'
                          : 'border-stone-200 hover:border-stone-400'
                      }`}
                    >
                      {/* Image Preview */}
                      <div className="relative aspect-square w-full bg-stone-100 overflow-hidden">
                        <img src={url} alt={`Product photo ${index + 1}`} className="h-full w-full object-cover" />

                        {/* Main Cover Ribbon */}
                        {isMain && (
                          <div className="absolute top-2 left-2 flex items-center gap-1 rounded-md bg-[#B27A52] px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-white shadow-sm">
                            <Check className="h-3 w-3" /> Main Cover
                          </div>
                        )}

                        {/* Delete Button */}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); removeImage(index); }}
                          title="Remove this photo"
                          className="absolute top-2 right-2 rounded-lg bg-white/90 p-1.5 text-rose-600 shadow-sm opacity-90 hover:bg-rose-50 hover:opacity-100 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Card Footer Actions */}
                      <div className="flex items-center justify-between p-2 text-xs bg-stone-50 border-t border-stone-100">
                        <span className="text-[10px] font-bold text-stone-400">Photo {index + 1}</span>
                        {!isMain ? (
                          <button
                            type="button"
                            onClick={() => {
                              setImage(url);
                              showToast('Set as main cover photo');
                            }}
                            className="text-[11px] font-bold text-[#B27A52] hover:underline"
                          >
                            Set as Main
                          </button>
                        ) : (
                          <span className="text-[11px] font-bold text-emerald-700">Primary</span>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Card to add more photos */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessingPhotos}
                  className="flex aspect-square flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-300 bg-stone-50/50 p-4 text-stone-500 hover:border-[#B27A52] hover:bg-[#fbf3ec]/40 hover:text-[#B27A52] transition"
                >
                  <Plus className="h-6 w-6" />
                  <span className="mt-2 text-xs font-bold">Add More Photos</span>
                  <span className="mt-0.5 text-[10px] text-stone-400">Select multiple</span>
                </button>
              </div>

              {(isProcessingPhotos || isGeneratingDetails) && (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-center text-xs font-semibold text-amber-900">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#B27A52]" />
                  <span>
                    {isGeneratingDetails
                      ? (aiStatusText || 'AI is reading product details from the photo…')
                      : 'Uploading and optimizing photos…'}
                  </span>
                </div>
              )}

              {aiGroundingSources.length > 0 && !isGeneratingDetails && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900">
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                    <Globe className="h-3.5 w-3.5" /> Verified online:
                  </span>
                  {aiGroundingSources.map(source => (
                    <a
                      key={source.url}
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 font-semibold text-emerald-800 hover:bg-emerald-100 transition truncate max-w-[220px]"
                      title={source.url}
                    >
                      {source.title}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeInventoryMatches.length > 0 && (
            <div className="mt-4 space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50/95 p-4 text-xs shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-bold text-amber-950">
                      {activeInventoryMatches[0].matchType === 'exact'
                        ? 'This product is already in your inventory'
                        : activeInventoryMatches[0].matchType === 'existing-line'
                          ? 'Matching product line found in your inventory'
                          : 'Possible duplicate product found in your inventory'}
                    </p>
                    <p className="text-[11px] text-amber-800">
                      Review the existing item below before saving a duplicate listing.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {activeInventoryMatches.map(match => {
                  const hasNewVariationsToMerge = !productToEdit && (variants.length > 0 || uploadedImages.length > 0);
                  return (
                    <div
                      key={match.productId}
                      className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 flex items-center justify-center">
                          {match.image ? (
                            <img src={match.image} alt={match.name} className="h-full w-full object-cover" />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-stone-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-bold text-stone-900">{match.name}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              match.matchType === 'exact'
                                ? 'bg-rose-100 text-rose-800'
                                : match.matchType === 'existing-line'
                                  ? 'bg-[#e6f3f5] text-[#176b84]'
                                  : 'bg-amber-100 text-amber-800'
                            }`}>
                              {match.matchType === 'exact'
                                ? 'In Inventory'
                                : match.matchType === 'existing-line'
                                  ? 'Existing Line'
                                  : `${Math.round(match.score * 100)}% Match`}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-stone-600">
                            {match.brand || 'Unbranded'}{match.unit ? ` · ${match.unit}` : ''} · GH₵{match.price.toFixed(2)} · {match.stockCount} in stock
                            {match.existingVariantCount > 0 ? ` · ${match.existingVariantCount} variation${match.existingVariantCount === 1 ? '' : 's'}` : ''}
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-amber-900">{match.reason}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {onSelectExistingProduct && (
                          <>
                            <button
                              type="button"
                              onClick={() => switchToExistingInventoryProduct(match, false)}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-800 hover:bg-stone-50"
                            >
                              Open Existing <ArrowRight className="h-3 w-3" />
                            </button>
                            {hasNewVariationsToMerge && match.newVariantNames.length > 0 && (
                              <button
                                type="button"
                                onClick={() => switchToExistingInventoryProduct(match, true)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#176b84] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#125569]"
                              >
                                <Sparkles className="h-3 w-3" /> Merge New Variations
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setDismissedMatchIds(prev => [...prev, match.productId])}
                          className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                        >
                          Ignore
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className="border-t border-stone-200 pt-6">
          <div className="mb-4">
            <h3 className="text-lg font-bold text-stone-900">Base price and stock</h3>
            <p className="mt-1 text-xs text-stone-500">Default pricing if no specific variation is chosen.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="font-bold text-stone-800">
              Selling price (GHS) <span className="text-rose-600">*</span>
              <input type="number" min="0" step="0.01" required value={price || ''} onChange={event => setPrice(Number(event.target.value) || 0)} className={`${fieldClass} text-base font-bold`} />
            </label>
            <label className="font-bold text-stone-800">
              {usesVariations ? 'Total units across variations' : 'Units in stock'} <span className="text-rose-600">*</span>
              <input
                type="number"
                min="0"
                required
                readOnly={usesVariations}
                value={usesVariations ? variantStockTotal : stockCount}
                onChange={event => { const count = Number(event.target.value) || 0; setStockCount(count); setInStock(count > 0); }}
                className={`${fieldClass} text-base font-bold ${usesVariations ? 'cursor-not-allowed bg-stone-100 text-stone-600' : ''}`}
              />
              {usesVariations && <span className="mt-1 block text-[11px] font-normal text-stone-500">Calculated automatically from the variation stock values below.</span>}
            </label>
            <label className="font-bold text-stone-800">
              Category
              <select value={category} onChange={event => setCategory(event.target.value as CategoryType)} className={`${fieldClass} font-normal`}>
                {categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="font-bold text-stone-800">
              Old price <span className="font-normal text-stone-400">(optional)</span>
              <input type="number" min="0" step="0.01" value={originalPrice || ''} onChange={event => setOriginalPrice(event.target.value ? Number(event.target.value) : undefined)} placeholder="Show a discount" className={`${fieldClass} font-normal`} />
            </label>
            <label className="font-bold text-stone-800">
              Wholesale price <span className="font-normal text-stone-400">(optional)</span>
              <input type="number" min="0" step="0.01" value={wholesalePrice || ''} onChange={event => setWholesalePrice(event.target.value ? Number(event.target.value) : undefined)} placeholder="For wholesale buyers" className={`${fieldClass} font-normal`} />
              <span className="mt-1 block text-[11px] font-normal text-stone-500">Shown instead of retail price for customers marked as &quot;wholesale&quot;.</span>
            </label>
            <label className="font-bold text-stone-800">
              Delivery price <span className="font-normal text-stone-400">(optional)</span>
              <input type="number" min="0" step="0.01" value={deliveryPrice ?? ''} onChange={event => setDeliveryPrice(event.target.value ? Number(event.target.value) : undefined)} placeholder="Use the normal delivery price" className={`${fieldClass} font-normal`} />
            </label>
          </div>
        </section>

        {/* Variations & Pricing Section */}
        <section className="border-t border-stone-200 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-[#B27A52]" />
                <h3 className="text-lg font-bold text-stone-900">Product Variations & Photos</h3>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                Use this only when customers choose between sellable options. Each variation has its own price, stock, and photo; the base stock is not used for variation orders.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {uploadedImages.length >= 2 && (
                <button
                  type="button"
                  onClick={() => void analyzePhotosWithAI(uploadedImages, productToEdit ? 'variations-only' : 'full')}
                  disabled={isGeneratingDetails || isProcessingPhotos}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#248da0]/30 bg-[#e6f3f5] px-3 py-1.5 text-xs font-bold text-[#176b84] hover:bg-[#d9edf0] transition disabled:opacity-60"
                >
                  {isGeneratingDetails ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  Detect from Photos (AI)
                </button>
              )}
              <button
                type="button"
                onClick={addManualVariant}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50 transition"
              >
                <Plus className="h-3.5 w-3.5" /> Add Variation
              </button>
            </div>
          </div>

          {aiVariationNotice && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{aiVariationNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setAiVariationNotice('')}
                aria-label="Dismiss notice"
                className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-4">
            <div>
              <p className="text-xs font-bold text-stone-800 uppercase tracking-wider">Option attributes</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => addPresetOption('Color', ['Red', 'Blue', 'Black'])} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50">
                  + Add colour
                </button>
                <button type="button" onClick={() => addPresetOption('Size', ['Small', 'Medium', 'Large'])} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50">
                  + Add size
                </button>
                <button type="button" onClick={() => addPresetOption('Volume', ['30ml', '50ml', '100ml'])} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50">
                  + Add volume
                </button>
                <button type="button" onClick={addOption} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50">
                  + Custom option
                </button>
                {options.length > 0 && (
                  <button type="button" onClick={generateVariants} className="rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-stone-800 transition">
                    Generate Combinations
                  </button>
                )}
              </div>

              {options.map((option, index) => (
                <div key={index} className="mt-2.5 grid grid-cols-[1fr_2fr_auto] gap-2 items-center">
                  <input
                    aria-label="Option name"
                    value={option.name}
                    onChange={event => setOptions(previous => previous.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))}
                    placeholder="Option name (e.g. Size)"
                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                  />
                  <input
                    aria-label="Option values"
                    value={option.values.join(', ')}
                    onChange={event => setOptions(previous => previous.map((item, itemIndex) => itemIndex === index ? { ...item, values: event.target.value.split(',').map(value => value.trim()).filter(Boolean) } : item))}
                    placeholder="Values separated by commas (e.g. 30ml, 50ml, 100ml)"
                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setOptions(previous => previous.filter((_, itemIndex) => itemIndex !== index))}
                    aria-label="Remove option"
                    className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-200 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Individual Variations Table */}
            {variants.length > 0 ? (
              <div className="pt-2 border-t border-stone-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wider text-stone-800">
                    Configured Variations ({variants.length})
                  </p>
                  <p className="text-[11px] text-stone-500">
                    Check each row before saving: photo, customer label, price, then stock.
                  </p>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {variants.map((v, vIdx) => (
                    <div
                      key={v.id || vIdx}
                      className="grid grid-cols-1 sm:grid-cols-[auto_1fr_100px_100px_80px_auto] items-center gap-3 rounded-xl border border-stone-200 bg-white p-3 shadow-xs"
                    >
                      {/* Variant Photo & Image Selector */}
                      <div className="relative group shrink-0">
                        <div className="relative h-14 w-14 rounded-lg border border-stone-300 overflow-hidden bg-stone-100 flex items-center justify-center">
                          {v.image ? (
                            <img src={v.image} alt={v.name} className="h-full w-full object-cover" />
                          ) : (
                            <ImageIcon className="h-5 w-5 text-stone-400" />
                          )}
                        </div>
                        <label
                          className="absolute inset-0 cursor-pointer flex flex-col items-center justify-center bg-black/60 text-[9px] font-bold text-white opacity-0 group-hover:opacity-100 rounded-lg transition-opacity"
                          title="Upload new photo for this variation"
                        >
                          <Upload className="h-3.5 w-3.5 mb-0.5" />
                          Change
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                try {
                                  const adminToken = localStorage.getItem('admin_auth_token');
                                  if (!adminToken) throw new Error('Sign in as admin first.');
                                  const url = await uploadImageToR2(file, adminToken);
                                  setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, image: url } : item));
                                  if (!uploadedImages.includes(url)) {
                                    setUploadedImages(prev => [...prev, url]);
                                  }
                                  showToast(`Photo updated for ${v.name}`);
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : 'Could not upload variant image');
                                }
                              }
                            }}
                          />
                        </label>
                      </div>

                      {/* Variant Name & Photo Quick Picker */}
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">Variation Name</label>
                        <input
                          value={v.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, name: val } : item));
                          }}
                          placeholder="e.g. 50ml, Rose Gold, 1kg"
                          className="mt-1 w-full rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-semibold text-stone-900 focus:border-[#B27A52] outline-none"
                        />
                        <input
                          value={v.barcode || ''}
                          onChange={(e) => setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, barcode: e.target.value } : item))}
                          inputMode="numeric"
                          placeholder="Variation barcode (optional)"
                          className="mt-1.5 w-full rounded-md border border-stone-300 px-2.5 py-1.5 text-xs text-stone-900 focus:border-[#B27A52] outline-none"
                        />
                        <input
                          value={v.serialNumber || ''}
                          onChange={(e) => setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, serialNumber: e.target.value } : item))}
                          placeholder="Variation serial number (optional)"
                          className="mt-1.5 w-full rounded-md border border-stone-300 px-2.5 py-1.5 text-xs text-stone-900 focus:border-[#B27A52] outline-none"
                        />
                        {uploadedImages.length > 1 && (
                          <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto py-0.5">
                            <span className="text-[10px] text-stone-400 shrink-0">Pick photo:</span>
                            {uploadedImages.map((imgUrl, imgIdx) => (
                              <button
                                key={imgIdx}
                                type="button"
                                title={`Assign gallery photo ${imgIdx + 1}`}
                                onClick={() => setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, image: imgUrl } : item))}
                                className={`h-6 w-6 rounded border overflow-hidden shrink-0 transition ${
                                  v.image === imgUrl ? 'border-[#B27A52] ring-2 ring-[#B27A52]/40' : 'border-stone-200 opacity-60 hover:opacity-100'
                                }`}
                              >
                                <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Variant Price */}
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">Retail (GHS)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={v.price || ''}
                          placeholder={price > 0 ? String(price) : '0.00'}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, price: val } : item));
                          }}
                          className="mt-1 w-full rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-bold text-stone-900 focus:border-[#B27A52] outline-none"
                        />
                      </div>

                      {/* Variant Wholesale Price */}
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">Wholesale (GHS)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={v.wholesalePrice ?? ''}
                          placeholder="Optional"
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : undefined;
                            setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, wholesalePrice: val } : item));
                          }}
                          className="mt-1 w-full rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-bold text-stone-900 focus:border-[#B27A52] outline-none"
                        />
                      </div>

                      {/* Variant Stock */}
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">Stock</label>
                        <input
                          type="number"
                          min="0"
                          value={v.stockCount ?? 0}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, stockCount: val, inStock: val > 0 } : item));
                          }}
                          className="mt-1 w-full rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-semibold text-stone-900 focus:border-[#B27A52] outline-none"
                        />
                      </div>

                      <div className="sm:col-span-full">
                        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-stone-500">Description for {v.name || `variation ${vIdx + 1}`} <span className="normal-case text-rose-600">required</span></label>
                        <RichVariationDescription value={v.description || ''} onChange={description => setVariants(prev => prev.map((item, idx) => idx === vIdx ? { ...item, description } : item))} label={`Description for ${v.name || `variation ${vIdx + 1}`}`} />
                        <p className="mt-1 text-[10px] text-stone-400">Admin/catalogue content only — this description is not shown at POS.</p>
                      </div>

                      {/* Delete Variant */}
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setVariants(prev => prev.filter((_, idx) => idx !== vIdx))}
                          title="Delete variation"
                          className="rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-stone-400 italic">
                No variations configured yet. Click "+ Add Variation" or add attributes and click "Generate Combinations".
              </p>
            )}
          </div>
        </section>

        <section className="border-t border-stone-200 pt-6">
          <div className="mb-4">
            <h3 className="text-lg font-bold text-stone-900">Product description</h3>
            <p className="mt-1 text-xs text-stone-500">Use a few simple sentences to explain the product.</p>
          </div>
          <textarea required rows={4} value={description} onChange={event => setDescription(event.target.value)} placeholder="Example: A light face cream that helps dry skin feel soft and hydrated." className={fieldClass} />
          <div className="mt-4 flex items-center justify-between rounded-lg bg-stone-50 p-3">
            <div>
              <p className="font-bold text-stone-800">Show this product in the shop</p>
              <p className="mt-0.5 text-xs text-stone-500">Customers can see and buy it when this is on.</p>
            </div>
            <button type="button" onClick={() => setIsPublished(!isPublished)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${isPublished ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'}`}>
              {isPublished ? 'On' : 'Off'}
            </button>
          </div>
        </section>

        <details className="border-t border-stone-200 pt-5">
          <summary className="cursor-pointer list-none font-bold text-stone-800">
            More product details <span className="font-normal text-stone-400">(optional)</span>
          </summary>
          <div className="mt-4 space-y-5">
            <label className="block font-bold text-stone-800">
              Product type
              <input value={categoryLabel} onChange={event => setCategoryLabel(event.target.value)} placeholder="Example: Face cream" className={`${fieldClass} font-normal`} />
            </label>
            <label className="block font-bold text-stone-800">
              Made in
              <input value={origin} onChange={event => setOrigin(event.target.value)} placeholder="Example: Ghana" className={`${fieldClass} font-normal`} />
            </label>
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="font-bold text-stone-800">
                How to use
                <textarea rows={3} value={howToUse} onChange={event => setHowToUse(event.target.value)} placeholder="Simple instructions" className={`${fieldClass} font-normal`} />
              </label>
              <label className="font-bold text-stone-800">
                Ingredients
                <textarea rows={3} value={ingredients} onChange={event => setIngredients(event.target.value)} placeholder="List the main ingredients" className={`${fieldClass} font-normal`} />
              </label>
            </div>
            <label className="block font-bold text-stone-800">
              Benefits
              <textarea rows={3} value={benefits} onChange={event => setBenefits(event.target.value)} placeholder="What will this product help with?" className={`${fieldClass} font-normal`} />
            </label>
            <div>
              <p className="font-bold text-stone-800">Small label</p>
              <select value={badge || ''} onChange={event => setBadge((event.target.value as Product['badge']) || undefined)} className={`${fieldClass} max-w-xs font-normal`}>
                <option value="">No label</option>
                <option value="Bestseller">Bestseller</option>
                <option value="New In">New arrival</option>
                <option value="CR Exclusive">CR exclusive</option>
                <option value="Sale">Sale</option>
              </select>
            </div>
          </div>
        </details>

        <footer className="sticky bottom-0 -mx-5 flex items-center justify-between border-t border-stone-200/60 dark:border-white/5 bg-[#fcf8f6]/95 dark:bg-[#191316]/95 px-5 py-4 backdrop-blur sm:-mx-7 sm:px-7">
          <button type="button" onClick={onClose} disabled={isSaving} className="clay-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={isSaving} className="clay-btn-primary">
            <Save className="h-4 w-4" />
            {isSaving ? 'Saving...' : productToEdit ? 'Save product' : 'Add product'}
          </button>
        </footer>
      </form>
    </div></div></div>
  );
};
