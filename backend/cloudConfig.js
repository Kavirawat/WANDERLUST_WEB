const cloudinary = require("cloudinary").v2;
const { CloudinaryStorage } = require("multer-storage-cloudinary");

cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET,
});

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: "Wanderlust_DEV",
    allowed_formats: ["png", "jpg", "jpeg", "webp"],
  },
});

function uploadBufferToCloudinary(buffer, folder = "Wanderlust_DEV") {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "image",
        allowed_formats: ["png", "jpg", "jpeg", "webp"],
      },
      (error, result) => {
        if (error) return reject(error);
        return resolve({
          url: result.secure_url || result.url,
          filename: result.public_id,
        });
      }
    );
    stream.end(buffer);
  });
}

module.exports = {
  cloudinary,
  storage,
  uploadBufferToCloudinary,
};
