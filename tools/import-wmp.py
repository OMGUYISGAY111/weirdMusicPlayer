"""Convert classic WMP art to inert player assets. No WMS or JS is evaluated."""
import argparse
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from PIL import Image

MAGENTA = (255, 0, 255)
RED = (255, 0, 0)


class Skin:
    def __init__(self, archive, output):
        self.archive = archive
        self.output = output
        self.files = {entry.filename.lower(): entry for entry in archive.infolist()}
        self.ini = []

    def bitmap(self, name, keys=(MAGENTA,)):
        entry = self.files[name.lower() + '.bmp']
        if entry.file_size > 8 * 1024 * 1024:
            raise ValueError('BMP 超出限制')
        with Image.open(BytesIO(self.archive.read(entry)), formats=['BMP']) as source:
            if max(source.size) > 4096 or source.width * source.height > 2_000_000:
                raise ValueError('BMP 尺寸过大')
            image = source.convert('RGB')
        if keys:
            alpha = bytes(0 if rgb in keys else 255 for rgb in image.getdata())
            image.putalpha(Image.frombytes('L', image.size, alpha))
        return image.convert('RGBA')

    def slider(self, length, vertical=False):
        # WMS borderSize=7 preserves both caps. Tile only the centre pixel.
        image = self.bitmap('vertical_slider' if vertical else 'horizontal_slider')
        if vertical:
            image = image.transpose(Image.Transpose.TRANSPOSE)
        rail = Image.new('RGBA', (length, image.height))
        rail.paste(image.crop((0, 0, 7, image.height)))
        rail.paste(image.crop((7, 0, 8, image.height)).resize((length - 14, image.height)), (7, 0))
        rail.paste(image.crop((8, 0, 15, image.height)), (length - 7, 0))
        return rail.transpose(Image.Transpose.TRANSPOSE) if vertical else rail

    def section(self, name, **fields):
        self.ini.append(f'[{name}]\n' + ''.join(f'{k}={v}\n' for k, v in fields.items()))

    def part(self, name, x, y, w, h, **fields):
        self.section(name, X=x, Y=y, Width=w, Height=h, **fields)

    def start(self, name, image):
        self.section('Skin', Name=name)
        self.section('Window', Width=image.width, Height=image.height, AlphaClip=1)
        image.save(self.output / 'background.png')

    def controls(self, names, x, y, boxes):
        # Coordinates are bounds of the original color-map buttons, in the strip's space.
        for state, file in zip(('', '-hover', '-pressed'), names):
            strip = self.bitmap(file)
            for button, (l, t, r, b) in boxes.items():
                strip.crop((l, t, r, b)).save(self.output / (button + state + '.png'))
                if not state:
                    self.part(button, x + l, y + t, r - l, b - t, ZIndex=4)

    def half_life(self):
        """Half-Life 2, The Skins Factory. Fixed names and mainView coordinates only."""
        assets = self.output / 'assets'
        assets.mkdir()

        def raw(name):
            return self.archive.read(self.files[name.lower()])

        def clear_key(image):
            alpha = bytes(0 if (r, g, b) == MAGENTA else a for r, g, b, a in image.getdata())
            image.putalpha(Image.frombytes('L', image.size, alpha))
            return image

        def png(name):
            with Image.open(BytesIO(raw(name + '.png')), formats=['PNG']) as src:
                if max(src.size) > 4096 or src.width * src.height > 1_000_000:
                    raise ValueError('PNG 尺寸过大')
                image = src.convert('RGBA')
            return clear_key(image)

        def save(name, image=None):
            if image is None:
                image = png(name)
            image.save(assets / (name + '.png'))
            return 'assets/' + name + '.png'

        def copy(name):
            (assets / name).write_bytes(raw(name))
            return 'assets/' + name

        def animation(name, frames, durations):
            # Reserve palette entry 255 for transparency, including fully open frames.
            indexed = []
            for frame in frames:
                pal = frame.convert('RGB').quantize(colors=255)
                pal.putpalette(pal.getpalette() + [0] * (768 - len(pal.getpalette())))
                pal.paste(255, mask=frame.getchannel('A').point(lambda value: 255 if value < 128 else 0))
                indexed.append(pal)
            indexed[0].save(assets / (name + '.gif'), save_all=True, append_images=indexed[1:],
                            duration=durations, disposal=2, transparency=255, optimize=False)
            return 'assets/' + name + '.gif'

        # GIFs in the original clear the last frame to reveal the underlying static plate.
        def center_close():
            static = png('shutter_static')
            frames, durations = [], []
            with Image.open(BytesIO(raw('shutter_close.gif')), formats=['GIF']) as src:
                if src.size != static.size or src.size != (185, 185) or src.n_frames != 29:
                    raise ValueError('不支持的舱门动画')
                for i in range(src.n_frames):
                    src.seek(i)
                    frames.append(Image.alpha_composite(static, src.convert('RGBA')))
                    durations.append(src.info.get('duration', 70))
            return animation('shutter_close', frames, durations)

        back = Image.new('RGBA', (339, 300))
        back.alpha_composite(png('main_back'))
        back.alpha_composite(png('m_meta'), (71, 79))
        self.start('Half-Life 2', back)
        self.section('Colors', Accent='#ff7a22', Title='#ff7a22')
        self.part('Image.glass', 57, 54, 188, 188, Source=save('m_transparency'), ZIndex=10)
        self.part('Toggle.shutter', 193, 46, 17, 18, Text='机械舱门', AutoOpen=1,
                  Source=save('m_shutter_no'), ZIndex=30, Radius=0)
        for name in ('inner1', 'inner2', 'trans', 'outer'):
            copy('s_' + name + '.wav')
        # Independent tracks share one toggle. Keep the edges stationary in design space.
        def track(name, x, y, width, height, z, opening, closing, delay, reverse, sound, back_sound, **fields):
            self.part('Image.' + name, x, y, width, height, ZIndex=z, Group='shutter', ClosedX=x,
                      Source=opening, ClosedSource=closing, OpenDelay=delay, CloseDelay=reverse,
                      OpenSound='assets/s_' + sound + '.wav', CloseSound='assets/s_' + back_sound + '.wav', **fields)

        track('outer', 52, 50, 198, 197, 25, copy('shutter_out_open.gif'), copy('shutter_out_close.gif'),
              0, 3300, 'outer', 'outer')
        top = [png(f'shutter_f0{i}') for i in range(1, 10)]
        if any(im.size != (133, 120) for im in top):
            raise ValueError('不支持的机械盖尺寸')
        # Pillow treats a completely empty delta as a new GIF header. Keep a single
        # opaque backing pixel inside the hinge, already present on the base plate.
        top[-1].putpixel((12, 35), back.getpixel((218, 35)))
        track('lid', 206, 0, 133, 120, 20, animation('lid_open', top, 100),
              animation('lid_close', top[::-1], 100), 1500, 0, 'trans', 'trans', DynamicClip=1)
        track('center', 59, 56, 185, 185, 8, copy('shutter_open.gif'), center_close(),
              2300, 800, 'inner2', 'inner1')

        def hover_art(prefix, base=None):
            # 原包的洋红色键和 GIF 自带的透明索引可以同时存在。暂停图要在合成前清掉色键。
            name = prefix + '_hov'
            frames, durations = [], []
            with Image.open(BytesIO(raw(name + '.gif')), formats=['GIF']) as hover:
                if max(hover.size) > 256 or hover.n_frames != 4 or (base is not None and hover.size != (57, 54)):
                    raise ValueError('不支持的按钮动画')
                for i in range(hover.n_frames):
                    hover.seek(i)
                    frame = clear_key(hover.convert('RGBA'))
                    if base is not None:
                        image = base.copy()
                        image.alpha_composite(frame, (29, 4))
                        frame = image
                    frames.append(frame)
                    durations.append(hover.info.get('duration', 70))
            return animation('pause_hover' if base is not None else name, frames, durations)

        def button(kind, prefix, x, y, color=None, **fields):
            normal = png(prefix + '_no')
            if color:
                fields.update(HitMap=save(prefix + '_map'), HitColor='#' + color)
            hover = hover_art(prefix) if prefix in ('m_trans', 'm_logo') else copy(prefix + '_hov.gif')
            art = dict(Source=save(prefix + '_no', normal), HoverSource=hover,
                       PressedSource=save(prefix + '_do'))
            fields.update({kind + key: value for key, value in art.items()})
            if kind == 'Play':
                # The pause button sits inside the blue region of the transport strip.
                for state, suffix in [('Source', 'no'), ('PressedSource', 'do')]:
                    image = png('m_trans_' + suffix)
                    image.alpha_composite(png('m_pause_' + suffix), (29, 4))
                    fields['Pause' + state] = save('pause_' + suffix, image)
                fields['PauseHoverSource'] = hover_art('m_pause', normal)
            if kind == 'Mute':
                fields.update({'Volume' + k: v for k, v in art.items()})
            self.part(kind, x, y, *normal.size, ZIndex=5, Radius=0, **fields)

        for kind, color in [('Next', '0000ff'), ('Previous', '0066ff'), ('Stop', '0033ff'), ('Play', '0099ff')]:
            button(kind, 'm_trans', 229, 23, color)
        button('Mute', 'm_mute', 40, 189)
        button('More', 'm_logo', 103, 101, '0000ff', Group='shutter')
        button('Search', 'm_open', 133, 195, '0000ff', Group='shutter')
        button('Mode', 'm_win', 120, 239, '0000ff', OnClick='ToggleGroup:scope')
        button('Settings', 'm_win', 120, 239, '0033ff')
        button('Queue', 'm_win', 120, 239, '0066ff')
        button('Minimize', 'm_min', 247, 120, '0000ff')
        button('Library', 'm_min', 247, 120, '0033ff')
        button('Close', 'm_min', 247, 120, '0066ff')
        self.part('Visualizer', 107, 143, 90, 32, Effect='bars', Group='scope', ZIndex=7)
        for kind, x, y, width, size in [('Title', 83, 80, 139, 10), ('CurrentTime', 76, 95, 47, 8),
                                        ('Duration', 69, 112, 45, 8)]:
            self.part(kind, x, y, width, 14, FontSize=size,
                      FontFamily='Arial' if kind == 'Title' else 'Trebuchet MS', Color='#ff7a22',
                      ZIndex=6, Align='center', Bold=1, Group='shutter')
        for kind, name, x, y in [('Progress', 'seek', 67, 127), ('Volume', 'volume', 175, 96)]:
            strip, positions = png(name), png(name + '_map')
            count, extra = divmod(strip.width, positions.width)
            if extra or strip.height != positions.height or not 2 <= count <= 256:
                raise ValueError('无效的 WMP 序列图 ' + name)
            self.part(kind, x, y, *positions.size, Group='shutter', ZIndex=6, FrameCount=count,
                      PositionMap=save(name + '_map', positions), **{kind + 'TrackSource': save(name, strip)})

    def davinci(self):
        base = self.bitmap('img_davinci_base_screen')
        for name, x, y in [
            ('img_volume_area', 520, 137), ('btn_option_set_default', 186, 220),
            ('btn_screen_controls_default', 321, 152), ('btn_play_controls_default', 304, 287),
            ('btn_drawer_default', 367, 328),
        ]:
            base.alpha_composite(self.bitmap(name), (x, y))
        self.start('Da Vinci · 达芬奇', base)
        self.section('Colors', Accent='#93622f')
        for state, file in [('', 'default'), ('-hover', 'rv'), ('-pressed', 'down')]:
            strip = self.bitmap('btn_play_controls_' + file)
            button = strip.crop((57, 1, 86, 30))
            button.alpha_composite(strip.crop((114, 0, 129, 15)), (7, 7))
            button.save(self.output / ('pause' + state + '.png'))
        Image.new('RGBA', (1, 1), '#241c14').save(self.output / 'progress-track.png')
        self.controls(['btn_play_controls_' + s for s in ('default', 'rv', 'down')], 304, 287,
                      {'previous': (30, 1, 52, 23), 'play': (57, 1, 86, 30), 'next': (90, 1, 112, 23)})
        self.part('Visualizer', 297, 192, 157, 80, Color='#b19af8')
        self.part('Title', 302, 173, 108, 16, Color='#ffffff', FontSize=12)
        self.part('Duration', 415, 173, 36, 16, Color='#ffffff', FontSize=12, Align='right')
        self.bitmap('btn_progress_slider_default').save(self.output / 'progress-thumb.png')
        self.part('Progress', 297, 275, 155, 7)
        self.part('Queue', 216, 319, 21, 21, Hotspot=1)
        self.part('More', 360, 324, 27, 22, Hotspot=1)
        self.part('Mute', 203, 298, 21, 21, Hotspot=1)
        self.part('Volume', 504, 206, 79, 14, Rotation=-90, Color='#ffe5a7')
        self.part('Library', 187, 249, 21, 21, Hotspot=1)
        self.part('Settings', 193, 273, 21, 21, Hotspot=1)

    def headspace(self):
        # Use the full design canvas so the face never shifts as either ear moves.
        x = 261
        base = Image.new('RGBA', (760, 394))
        face = self.bitmap('head', (RED, MAGENTA))
        for name, left, top in [('play_controls_01_default', 48, 31), ('EQ_01_DF', 15, 214),
                                ('PL_01_DF', 204, 214), ('themebutton_01_default', 101, 232),
                                ('minimize_close_01_default', 101, 4)]:
            face.alpha_composite(self.bitmap(name), (left, top))
        base.alpha_composite(self.bitmap('vid_bkgd', ((255, 255, 255),)), (x + 9, 59))
        base.alpha_composite(face, (x, 0))
        self.start('Headspace · 绿色人头', base)
        self.section('Colors', Accent='#9462dc')
        face.save(self.output / 'art-1.png')
        self.part('Image.frame', x, 0, 234, 394, Source='art-1', ZIndex=3)
        self.part('Visualizer', x + 9, 59, 216, 158, Effect='Vortex', Color='#ad98f0', Radius=28, ZIndex=2)
        self.controls(['play_controls_' + s for s in ('01_default', '02_rollover', '03_down')], x + 48, 31,
                      {'previous': (1, 1, 24, 24), 'play': (26, 1, 49, 24), 'next': (77, 1, 100, 24)})
        for key, file in [('pause', 'pause_01_default'), ('progress-track', 'progressbar'),
                          ('progress-fill', 'progressbar_foreground'), ('progress-thumb', 'thumb_01_default')]:
            self.bitmap(file).save(self.output / (key + '.png'))
        self.part('Progress', x + 39, 223, 163, 9, ZIndex=4)
        self.part('Minimize', x + 101, 4, 14, 16, Hotspot=1, ZIndex=5)
        self.part('Close', x + 116, 4, 14, 16, Hotspot=1, ZIndex=5)
        self.part('Stop', x + 100, 32, 23, 23, Hotspot=1, ZIndex=4)
        self.part('More', x + 101, 232, 35, 31, Hotspot=1, ZIndex=4)
        self.part('Toggle.audio', x + 15, 214, 20, 19, Hotspot=1, Text='均衡器', ZIndex=4)
        self.part('Toggle.track', x + 204, 214, 19, 20, Hotspot=1, Text='播放列表', ZIndex=4)
        self.part('Toggle.fx', x + 167, 32, 23, 23, Hotspot=1, Text='切换可视化', ZIndex=4)
        strip = self.bitmap('viz_drop')
        for name, left, top in [('L', 9, 3), ('R', 135, 3), ('X', 157, 8)]:
            strip.alpha_composite(self.bitmap('viz_drop_' + name + '_01_default'), (left, top))
        strip.save(self.output / 'art-8.png')
        self.part('Image.effects', x + 30, 59, 174, 26, Group='fx', Source='art-8', ZIndex=5)
        self.part('Effects', x + 39, 62, 148, 21, Group='fx', Color='#ffffff', FontSize=11, ZIndex=6)
        self.part('Toggle.dismiss', x + 187, 67, 13, 13, Group='fx', Target='fx', Hotspot=1, Text='关闭特效栏', ZIndex=6)

        # Both drawers are behind the head. Only the handles remain exposed when closed.
        for group, side, start, end, width, ear, inset, handle, close, slot in [
            ('audio', 'left', 207, 0, 269, 0, 84, 8, 72, 2),
            ('track', 'right', 277, 488, 272, 185, 13, 61, 4, 3),
        ]:
            left = side == 'left'
            panel = Image.new('RGBA', (width, 170))
            panel.paste('#285f03', (inset, 10, inset + (171 if left else 172), 150))
            for edge, dx, dy in [('top', 10, 0), ('left', 0, 0), ('bottom', 10, 137), ('right', 166, 0)]:
                panel.alpha_composite(self.bitmap('drawer_bkgrnd_' + edge), (inset + dx, 10 + dy))
            for edge, top in [('top', 0), ('bottom', 150)]:
                panel.alpha_composite(self.bitmap(side + '_drawer_' + edge), (inset, top))
            trim = self.bitmap('left_drawer_right' if left else 'right_drawer_left')
            panel.alpha_composite(trim, (251 if left else 0, 0))
            panel.alpha_composite(self.bitmap(side + '_ear'), (ear, 0))
            if left:
                # The non-audio reference marks preserve the original neutral EQ position.
                # Volume remains a player control, not an image.
                rail = self.slider(71)
                panel.alpha_composite(rail, (92, 21))
                rail.save(self.output / 'volume-track.png')
                self.bitmap('horizontal_thumb').save(self.output / 'volume-thumb.png')
                panel.alpha_composite(self.bitmap('horizontal_thumb'), (123, 21))
                track, thumb = self.slider(76, vertical=True), self.bitmap('vertical_thumb')
                for band in range(10):
                    panel.alpha_composite(track, (95 + 15 * band, 54))
                    panel.alpha_composite(thumb, (95 + 15 * band, 86))
            panel.save(self.output / f'art-{slot}.png')
            self.part('Surface.' + group, end, 86, width, 170, Group=group, ClosedX=start, Source=f'art-{slot}')
            prefix = 'L' if left else 'R'
            icon = 4 if left else 6
            for i, action in enumerate(['open', 'close']):
                arrow = self.bitmap(f'{prefix}_drwr_{action}_01_default')
                arrow.save(self.output / f'art-{icon + i}.png')
            self.part('Toggle.handle' + group, end + ear + handle, 152 if left else 151,
                      arrow.width, arrow.height, Target=group, Group=group, ClosedX=start + ear + handle,
                      Source=f'art-{icon + 1}', ClosedSource=f'art-{icon}', Text='均衡器' if left else '播放列表')
            self.part('Toggle.close' + group, end + ear + close, 93, 11, 11, Group=group,
                      Target=group, Text='×', Color='#0a2301', FontSize=12, Bold=1)
        self.part('Volume', 173, 107, 71, 11, Group='audio')
        self.part('Label.balance', 109, 118, 54, 12, Text='Balance', FontSize=9, Color='#77ce07', Group='audio')
        self.part('Label.volume', 192, 118, 48, 12, Text='Volume', FontSize=9, Color='#77ce07', Group='audio')
        self.part('Mute', 192, 118, 48, 12, Group='audio', Hotspot=1, ZIndex=2)
        self.part('Label.reset', 224, 222, 27, 12, Text='reset', FontSize=9, Color='#dddddd', Group='audio')
        self.part('Queue', 501, 96, 172, 140, Inline=1, Group='track', FontSize=11, Color='#ffffff')


def convert(path, destination):
    if path.stat().st_size > 32 * 1024 * 1024:
        raise ValueError('WMZ 超出限制')
    destination.mkdir(parents=True, exist_ok=True)
    with ZipFile(path) as archive, TemporaryDirectory(dir=destination) as tmp:
        if len(archive.infolist()) > 512 or sum(e.file_size for e in archive.infolist()) > 64 * 1024 * 1024:
            raise ValueError('WMZ 条目或解压体积超出限制')
        out = Path(tmp) / 'skin'
        out.mkdir()
        skin = Skin(archive, out)
        if {'hl2_se.wms', 'main_back.png', 'shutter_open.gif', 'm_trans_map.png'} <= skin.files.keys():
            name = 'WMP Half-Life 2'
            skin.half_life()
        elif 'img_davinci_base_screen.bmp' in skin.files and 'davinci.wms' in skin.files:
            name = 'WMP Da Vinci'
            skin.davinci()
        elif 'head.bmp' in skin.files and 'headspace.wms' in skin.files:
            name = 'WMP Headspace'
            skin.headspace()
        else:
            # Never use archive paths as output paths, even for unknown skins.
            name = 'WMP-BMP-' + path.stem
            for i, key in enumerate(skin.files):
                if key.endswith('.bmp'):
                    skin.bitmap(key[:-4], ()).save(out / f'{i:03}.png')
            if not any(out.iterdir()):
                raise ValueError('没有支持的 BMP 素材')
        if skin.ini:
            (out / 'skin.ini').write_text('\n'.join(skin.ini), encoding='utf-8')
        target = destination / name
        if target.exists():
            raise FileExistsError(f'目标已存在，未覆盖 {target}')
        out.rename(target)
        print(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    parser.add_argument('archives', nargs='+', type=Path)
    args = parser.parse_args()
    for wmz in args.archives:
        convert(wmz, args.destination)
