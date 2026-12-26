# 衣序示例素材制作记录

本地示例素材制作于 2026 年 12 月 26 日，使用内置 ImageGen 生成。通勤组合以用户提供的 Antigravity 稿中的服装为参考。下列文件用 WebP 编码，页面用 CSS 取出各件衣物和每套模特预览。已生成的图不携带任何用户数据。运行应用无需再次生成。

每个组合图均按从左到右、从上到下的顺序对应四件基础款。三个模特画面依次对应通勤、约会和休闲。更新图片时应同时核对 `src/domain/defaults.ts`、`modelIndex` 和实机预览。自己录入的单品不会套用无关的示例照片。公开网站没有参与这些内置图片的制作。

以下为当次请求的原始英文提示词。模型和采样变化可能产生不同的结果。

## 通勤组合

[core.webp](../public/looks/core.webp)

```text
Use case: background-extraction, a transparent product photography sprite sheet for a wardrobe app. Reference: only the four garments on the left of the supplied design, remove all the interface, marks, locks, people, UI, text and background entirely. Reproduce closely these same 4 independent top-down photographic cutouts, arranged as a square 2x2 grid of equal square cells in a single high-resolution 2048 x 2048 transparent image. One item per quadrant with a small transparent margin around all edges of each cell. NO LINES. Top left: a carefully folded charcoal gray wool short boxy jacket, soft pointed collar, covered center placket, one cuff sleeve folded in front to the side as in the reference. Top right: a neat heather grey crew neck sweater layered over white tee, long sleeves laid flat, white neck and a little hem visible. Bottom left: dark indigo straight jeans pressed and folded into the same elegant angled V as the reference with back pocket and leg angled up to the left. Bottom right: a pair of light grey and white leather German army trainers, grey rubber soles, athletic low profile, arranged in two neat horizontal rows, facing in opposite directions as in the reference. Keep the textures beautifully tactile and realistic, soft directional top-left studio light, impeccable catalog photography, no stretching. Entire pieces intact. NO background, no model, no tags or branding.
```

## 约会组合

[date.webp](../public/looks/date.webp)

```text
Use case: product photography. Create a single square 2048x2048 transparent digital wardrobe sprite sheet of FOUR photorealistic clothes flat lays. Precisely two columns two rows, equally sized invisible square grid cells, one whole independent object centered in each quadrant with 7% transparent padding on all four sides of EACH cell. Do not overlap or cross the midlines. Entire objects visible, shot directly from overhead, on a fully transparent background. Every garment folded into a compact nearly square shape as if neatly laid in a luxury minimalist fashion boutique. Strong tactile fabrics, authentic seams, clean editorial photography, soft daylight from top left, subtle contact shadows only, not illustrated. No people, no lettering or logos, no hangers, no price labels, no lines, no frame. Top left: camel beige double-breasted belted trench coat with horn buttons, folded with one sleeve tucked across. Top right: fine ivory white ribbed mock turtleneck with neatly folded long sleeves. Lower left: tailored espresso brown pleated dress trousers, elegantly pressed and folded in half, one leg folded diagonally, waistband visible. Lower right: two black leather penny loafers with understated shine arranged horizontally, parallel in opposite directions, each seen side on.
```

## 休闲组合

[relaxed.webp](../public/looks/relaxed.webp)

```text
Use case: product photography. Create a single square 2048x2048 transparent digital wardrobe sprite sheet of FOUR photorealistic clothes flat lays. Precisely two columns two rows, equally sized invisible square grid cells, one whole independent object centered in each quadrant with 7% transparent padding on all four sides of EACH cell. Do not overlap or cross the midlines. Entire objects visible, shot directly from overhead, on a fully transparent background. Every garment folded into a compact nearly square shape as if neatly laid in a luxury minimalist fashion boutique. Strong tactile fabrics, authentic seams, clean editorial photography, soft daylight from top left, subtle contact shadows only, not illustrated. No people, no lettering or logos, no hangers, no price labels, no lines, no frame. Top left: deep sage olive-green hooded rain shell jacket, neatly folded with black waterproof zipper and hood oriented to the top. Top right: an ivory and navy horizontal Breton striped long-sleeved cotton sailor shirt, neatly folded with one sleeve across. Lower left: stone beige twill relaxed parachute chinos, pressed and folded with leg folded neatly in front. Lower right: pair of silvery grey chunky running sneakers with subtle white mesh detail and dark tread, arranged in two horizontal rows parallel facing opposite directions, each seen side on.
```

## 补充基础款

[essentials.webp](../public/looks/essentials.webp)

```text
Use case: product photography. Create a single square 2048x2048 transparent digital wardrobe sprite sheet of FOUR photorealistic clothes flat lays. Precisely two columns two rows, equally sized invisible square grid cells, one whole independent object centered in each quadrant with 7% transparent padding on all four sides of EACH cell. Do not overlap or cross the midlines. Entire objects visible, shot directly from overhead, on a fully transparent background. Every garment folded into a compact nearly square shape as if neatly laid in a luxury minimalist fashion boutique. Strong tactile fabrics, authentic seams, clean editorial photography, soft daylight from top left, subtle contact shadows only, not illustrated. No people, no lettering or logos, no hangers, no price labels, no lines, no frame. Top left: a folded dark navy quilted puffer jacket with down horizontal channels and zipper. Top right: a folded crisp white cotton button up dress shirt with structured spread collar and white buttons. Lower left: a solid graphite black short sleeve T-shirt, folded with ribbing round collar. Lower right: a neatly folded light powder blue loose sundress, subtle waist gathering and small buttons, top waist tie visible, with one short sleeve folded across.
```

## 三组模特示意

[lookbook.webp](../public/looks/lookbook.webp)

```text
Use case: photorealistic-natural, digital wardrobe lookbook preview asset. A single square high quality fashion photograph showing exactly THREE separate adult East Asian models posing independently for an editorial minimalist fashion catalogue on a continuous seamless cool pale gray studio cyclorama. Frame ALL THREE from head to toe, small amount of ground beneath shoes, even soft lighting from the top left, natural shadows, realistic anatomies, fine textured fabrics, no writing or logos or props. Keep ALL THREE standing still facing camera with relaxed neutral posture, arms close to body, each centered precisely at 1/6, 3/6 and 5/6 of the picture width and each within their own third, not touching, no overlap, no visible divider lines. Same size, about 88% of the canvas height. First on left: young adult androgynous East Asian male, mid-length wavy black hair, open charcoal gray wool short point-collar box jacket over heather-grey crewneck pullover with white T shirt hem and neck, dark indigo straight leg raw denim jeans, grey-white low German army sneakers. Center: adult East Asian female with sleek hair loosely tied at the back, warm camel beige belted trench coat left open over ivory ribbed turtleneck, espresso brown pleated full-length tailored trousers and polished black leather penny loafers. Right: adult East Asian female with short dark bob hairstyle wearing a sage olive green hooded rain jacket unzipped, navy and ivory striped Breton top underneath, light beige loose twill chinos and silver grey chunky running shoes. Styling is quiet, contemporary, expensive. No jewelry or bags.
```
