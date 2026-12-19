(function (global) {
  'use strict';

  // Configure these values with the customer's own Supabase project.
  const SUPABASE_URL = 'https://nwmnjwndhtbldbjjxtfq.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_KsB_ehbj-0PXBB1byVbjRA_XydLGFl-';
  const MEDIA_BUCKET = 'hajes-media';

  let client = null;

  try {
    const createFn = global.supabase && global.supabase.createClient;
    if (typeof createFn === 'function' && SUPABASE_URL && SUPABASE_ANON_KEY) {
      client = createFn(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
  } catch (err) {
    console.error('Supabase init error:', err);
  }

  async function uploadImageToStorage(file, folder = 'products') {
    if (!client || !file) return null;
    if (!file.type || !file.type.startsWith('image/')) {
      throw new Error('يُسمح برفع ملفات الصور فقط');
    }

    const compressedBlob = await compressImageToJpeg(file, 950, 0.84);
    const fileName = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;

    const { error } = await client.storage.from(MEDIA_BUCKET).upload(fileName, compressedBlob, {
      contentType: 'image/jpeg',
      upsert: false,
    });
    if (error) throw error;

    const { data } = client.storage.from(MEDIA_BUCKET).getPublicUrl(fileName);
    return data && data.publicUrl ? data.publicUrl : null;
  }

  function compressImageToJpeg(file, maxDim = 950, quality = 0.84) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d').drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('فشل ضغط الصورة'))),
            'image/jpeg',
            quality
          );
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  global.StoreCloud = {
    isEnabled: Boolean(client),
    client: client,
    uploadImageToStorage: uploadImageToStorage,
  };
})(window);