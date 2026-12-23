// GALLERY CRYPTO 3D kit: listing photos through Adobe Photoshop (optional step).
// The kit fills in JOB with the photo paths and runs this through AppleScript:
//   tell application id "com.adobe.Photoshop" to do javascript file "…/hero.jsx"
// For each photo: Auto Tone + Auto Contrast, Remove Background, place on the gallery's
// bone colour (#f5f3ee) with an even margin, 2400 px on the long side, saved as JPEG.
// If a step is not available in this Photoshop version it is skipped, never fatal.

#target photoshop
var JOB = /*JOB*/{"photos": [], "outDir": "", "log": ""}/*END*/;

app.displayDialogs = DialogModes.NO;
var prevUnits = app.preferences.rulerUnits;
app.preferences.rulerUnits = Units.PIXELS;
var lines = [];

function step(name, fn) {
  try { fn(); lines.push('ok ' + name); } catch (e) { lines.push('skip ' + name + ': ' + e); }
}

for (var i = 0; i < JOB.photos.length; i++) {
  var src = new File(JOB.photos[i]);
  if (!src.exists) { lines.push('missing ' + JOB.photos[i]); continue; }
  var doc = app.open(src);
  try {
    if (doc.mode !== DocumentMode.RGB) doc.changeMode(ChangeMode.RGB);
    doc.flatten();
    var layer = doc.activeLayer;
    if (layer.isBackgroundLayer) layer.isBackgroundLayer = false;
    step('auto tone', function () { layer.autoLevels(); });
    step('auto contrast', function () { layer.autoContrast(); });
    var cut = false;
    step('remove background', function () {
      executeAction(stringIDToTypeID('removeBackground'), undefined, DialogModes.NO);
      // Apply the mask the action leaves, so trimming sees the cut-out.
      var d = new ActionDescriptor(); var r = new ActionReference();
      r.putEnumerated(charIDToTypeID('Chnl'), charIDToTypeID('Chnl'), charIDToTypeID('Msk '));
      d.putReference(charIDToTypeID('null'), r); d.putBoolean(charIDToTypeID('Aply'), true);
      executeAction(charIDToTypeID('Dlt '), d, DialogModes.NO);
      cut = true;
    });
    if (cut) {
      step('trim', function () { doc.trim(TrimType.TRANSPARENT, true, true, true, true); });
      // Even margin: 12% of the long side on every edge.
      var w = doc.width.as('px'), h = doc.height.as('px');
      var pad = Math.round(Math.max(w, h) * 0.12);
      doc.resizeCanvas(UnitValue(w + pad * 2, 'px'), UnitValue(h + pad * 2, 'px'), AnchorPosition.MIDDLECENTER);
      var bg = doc.artLayers.add();
      bg.move(doc.activeLayer, ElementPlacement.PLACEAFTER);
      var c = new SolidColor(); c.rgb.hexValue = 'F5F3EE';
      doc.selection.selectAll(); doc.selection.fill(c); doc.selection.deselect();
      doc.flatten();
    }
    var longSide = Math.max(doc.width.as('px'), doc.height.as('px'));
    if (longSide > 2400) {
      var k = 2400 / longSide;
      doc.resizeImage(UnitValue(doc.width.as('px') * k, 'px'), UnitValue(doc.height.as('px') * k, 'px'), 72, ResampleMethod.BICUBICSHARPER);
    }
    var opts = new JPEGSaveOptions(); opts.quality = 10; opts.embedColorProfile = true;
    var name = src.name.replace(/\.[^.]+$/, '');
    doc.saveAs(new File(JOB.outDir + '/' + name + '.jpg'), opts, true, Extension.LOWERCASE);
    lines.push('saved ' + name + '.jpg');
  } catch (e) {
    lines.push('failed ' + src.name + ': ' + e);
  }
  doc.close(SaveOptions.DONOTSAVECHANGES);
}

app.preferences.rulerUnits = prevUnits;
var log = new File(JOB.log); log.open('w'); log.write(lines.join('\n')); log.close();
