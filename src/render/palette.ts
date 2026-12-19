/** 3D 材质的颜色。织物三色与界面变量同源，机件取木、钢的本色。 */
export const PALETTE = {
  ground: 0x2f5d9e,
  doup: 0xd8432b,
  weft: 0xd6b556,
  /** 各色纬纱：地纬与 weft 相同，其余是附加纬。 */
  wefts: {
    plain: 0xd6b556,
    linen: 0xc9c1ad,
    gold: 0xf7b500,
    rose: 0xe0609c,
    jade: 0x2f9d6a,
  },
  loop: 0xf3ead2,
  wood: 0x7a5a3c,
  woodDark: 0x5c432c,
  steel: 0x9aa7ad,
  /** 花部衬底：浅浅的陶土色，只起提示作用。 */
  motif: 0xeeb29b,
  /** 四种综各用一种可分辨的色调。 */
  heald: {
    ground: 0x4f8fb3,
    back: 0x3f9a78,
    doupA: 0x9a5fb5,
    doupB: 0xd48a2a,
  },
} as const;
