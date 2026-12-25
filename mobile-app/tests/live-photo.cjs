// Eyes behind a hand, on the phone (2026-12-25). ML Kit says where the eyes
// should be, hand or no hand, so what is there is looked at as well.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./support/screens.cjs');

const WIDTH = 480;
const HEIGHT = 640;
const EYES = [{ x: 195, y: 260 }, { x: 285, y: 260 }];

/** A face with two eyes, or a hand over them. */
function picture({ hand = false } = {}) {
  const data = new Uint8Array(WIDTH * HEIGHT * 4).fill(150);
  if (!hand) {
    for (const eye of EYES) {
      for (let y = eye.y - 8; y <= eye.y + 8; y += 1) {
        for (let x = eye.x - 21; x <= eye.x + 21; x += 1) {
          const iris = Math.hypot(x - eye.x, y - eye.y) < 8;
          data.fill(iris ? 50 : 190, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
        }
      }
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

function cut({ data, width }, { originX, originY, width: w, height: h }) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w * 4; x += 1) out[y * w * 4 + x] = data[((y + originY) * width + originX) * 4 + x];
  }
  return { data: out, width: w, height: h };
}

function phone({ hand = false, landmarks = { leftEye: { position: EYES[1] }, rightEye: { position: EYES[0] } }, noCrop = false } = {}) {
  const saved = [];
  const log = { crops: [], asked: null, removed: [] };
  const context = (image) => {
    let now = image;
    const self = {
      resize: () => self,
      crop: (box) => {
        log.crops.push(box);
        if (noCrop) throw new Error('no');
        now = cut(now, box);
        return self;
      },
      renderAsync: async () => ({
        image: now, width: now.width, height: now.height,
        release() {},
        saveAsync: async () => {
          saved.push(now);
          return { uri: `file:///${saved.length}.jpg`, width: now.width, height: now.height, base64: btoa(String.fromCharCode(saved.length - 1)) };
        },
      }),
    };
    return self;
  };
  const face = { frame: { left: 140, top: 160, width: 200, height: 260 }, rotationY: 0, rotationZ: 0, landmarks };
  const { takeLivePicture } = load('utils/livePhoto.ts', {
    '@react-native-ml-kit/face-detection': { default: { detect: async (_uri, options) => { log.asked = options; return [face]; } }, __esModule: true },
    'expo-file-system/legacy': { deleteAsync: async (uri) => { log.removed.push(uri); }, getInfoAsync: async () => ({ exists: true, size: 50_000 }) },
    'expo-image-manipulator': {
      ImageManipulator: { manipulate: (from) => context(from.image ?? picture({ hand })) },
      SaveFormat: { JPEG: 'jpeg' },
    },
    'jpeg-js': { decode: (bytes) => saved[bytes[0]] },
    './cameraChecks': load('utils/cameraChecks.ts', {}),
  }, { atob });
  const camera = { takePictureAsync: async () => ({ uri: 'file:///full.jpg' }) };
  return { log, take: () => takeLivePicture(camera, { maxBytes: 400_000, facingDown: null }) };
}

test('a hand over the eyes is seen, and eyes that can be seen are not called covered', async () => {
  const open = phone();
  assert.equal((await open.take()).reading.faces[0].eyesHidden, false);
  assert.equal(open.log.asked.landmarkMode, 'all');
  const [box] = open.log.crops;
  assert.ok(box.width < WIDTH / 2 && box.height < HEIGHT / 4, 'only the eyes are read, not the whole picture');
  assert.equal((await phone({ hand: true }).take()).reading.faces[0].eyesHidden, true);
});

test('nothing is said about eyes the phone could not look at', async () => {
  for (const unable of [{ landmarks: {} }, { landmarks: null }, { noCrop: true }]) {
    const { reading, photo } = await phone({ hand: true, ...unable }).take();
    assert.equal(reading.faces[0].eyesHidden, null);
    assert.ok(reading.light && photo, 'and the rest of the picture still counts');
  }
});

test('the small copies are deleted', async () => {
  const { log, take } = phone();
  const { photo } = await take();
  assert.deepEqual([...log.removed].sort(), ['file:///2.jpg', 'file:///3.jpg', 'file:///full.jpg']);
  assert.equal(photo.uri, 'file:///1.jpg');
});
