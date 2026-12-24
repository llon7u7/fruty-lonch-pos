import { useCallback, useEffect, useRef, useState } from 'react'
import { apiDelete, apiGet, apiPost, apiPut } from '../../shared/api'
import { fmtMoney } from '../../shared/format'
import type { Category, FullOptionGroup, Product } from '../../shared/types'
import Modal from '../components/Modal'

type Tab = 'categorias' | 'platillos' | 'grupos'

type ConfirmAction = {
  title: string
  message: string
  onConfirm: () => void | Promise<void>
}

interface CategoryModalProps {
  initial?: Category
  onClose: () => void
  onSaved: () => void
}

function CategoryModal({ initial, onClose, onSaved }: CategoryModalProps): React.JSX.Element {
  const [name, setName] = useState(initial?.name ?? '')
  const [isDailyMenu, setIsDailyMenu] = useState(initial?.is_daily_menu !== 0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async (): Promise<void> => {
    if (!name.trim()) {
      setError('Escribe el nombre de la categoría')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (initial) {
        await apiPut(`/api/categories/${initial.id}`, { name: name.trim(), is_daily_menu: isDailyMenu })
      } else {
        await apiPost('/api/categories', { name: name.trim(), is_daily_menu: isDailyMenu })
      }
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={initial ? 'Editar categoría' : 'Nueva categoría'} onClose={onClose}>
      <label className="mb-1 block text-sm font-medium text-zinc-700">Nombre</label>
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
        className="w-full rounded-lg border border-zinc-300 px-3 py-2 focus:border-emerald-600 focus:outline-none"
        placeholder="Ej. Guisados, Bebidas, Tiendita…"
      />
      <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
        <input type="checkbox" checked={isDailyMenu} onChange={(e) => setIsDailyMenu(e.target.checked)} className="h-4 w-4 accent-emerald-800" />
        Incluir esta categoría en el menú del día
      </label>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
          Cancelar
        </button>
        <button
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          Guardar
        </button>
      </div>
    </Modal>
  )
}

interface OptionGroupModalProps {
  initial?: FullOptionGroup
  categories: Category[]
  onClose: () => void
  onSaved: () => void
}

interface ItemRow {
  name: string
  price_delta: string
}

function OptionGroupModal({ initial, categories, onClose, onSaved }: OptionGroupModalProps): React.JSX.Element {
  const [name, setName] = useState(initial?.name ?? '')
  const [minSelect, setMinSelect] = useState(String(initial?.min_select ?? 1))
  const [maxSelect, setMaxSelect] = useState(String(initial?.max_select ?? 1))
  const [isRequired, setIsRequired] = useState(initial?.is_required === 1)
  const [isPriceBySize, setIsPriceBySize] = useState(initial?.is_price_by_size ?? false)
  const [sourceCategoryId, setSourceCategoryId] = useState(
    initial?.source_category_id == null ? '' : String(initial.source_category_id)
  )
  const [items, setItems] = useState<ItemRow[]>(
    initial?.items.map((i) => ({ name: i.name, price_delta: String(i.price_delta) })) ?? []
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dailyCategories = categories.filter((category) => category.is_daily_menu !== 0)
  const usesDailyCategory = sourceCategoryId !== ''

  const addItem = (): void => setItems((prev) => [...prev, { name: '', price_delta: '0' }])
  const updateItem = (index: number, patch: Partial<ItemRow>): void =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const removeItem = (index: number): void => setItems((prev) => prev.filter((_, i) => i !== index))

  const save = async (): Promise<void> => {
    const min = Number(minSelect)
    const max = Number(maxSelect)
    const cleanItems = items
      .filter((i) => i.name.trim())
      .map((i) => ({ name: i.name.trim(), price_delta: Number(i.price_delta) || 0 }))
    if (!name.trim()) {
      setError('Escribe el nombre del grupo (ej. Tamaño, Guarniciones, Extras)')
      return
    }
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 || min > max) {
      setError('El rango de elección es inválido (mínimo ≤ máximo)')
      return
    }
    if (!usesDailyCategory && cleanItems.length === 0) {
      setError('Agrega al menos una opción al grupo')
      return
    }
    if (usesDailyCategory && (!isRequired || min !== 1 || max !== 1 || isPriceBySize)) {
      setError('Las opciones de una categoría del menú deben ser obligatorias y elegir una sola')
      return
    }
    if (isPriceBySize && (min !== 1 || max !== 1 || cleanItems.some((item) => item.price_delta <= 0))) {
      setError('Para definir el precio por tamaño, configura una sola opción y asigna un precio mayor que cero a cada tamaño')
      return
    }
    setSaving(true)
    setError('')
    const body = {
      name: name.trim(),
      min_select: min,
      max_select: max,
      is_required: isRequired,
      is_price_by_size: isPriceBySize,
      source_category_id: usesDailyCategory ? Number(sourceCategoryId) : null,
      items: usesDailyCategory ? [] : cleanItems
    }
    try {
      if (initial) {
        await apiPut(`/api/option-groups/${initial.id}`, body)
      } else {
        await apiPost('/api/option-groups', body)
      }
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'h-11 w-full rounded-lg border border-zinc-300 px-3 py-2 text-base leading-6 text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none'

  return (
    <Modal title={initial ? 'Editar grupo de opciones' : 'Nuevo grupo de opciones'} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-zinc-700">Nombre del grupo</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputCls}
            placeholder="Ej. Tamaño, Guarniciones (elige 2), Extras…"
          />
        </div>
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-zinc-700">Origen de las opciones</label>
          <select
            value={sourceCategoryId}
            onChange={(e) => {
              setSourceCategoryId(e.target.value)
              if (e.target.value) {
                setMinSelect('1')
                setMaxSelect('1')
                setIsRequired(true)
                setIsPriceBySize(false)
              }
            }}
            className={inputCls}
          >
            <option value="">Opciones capturadas manualmente</option>
            {dailyCategories.map((category) => (
              <option key={category.id} value={category.id}>
                Productos activos de «{category.name}» en el menú del día
              </option>
            ))}
          </select>
        </div>
        {usesDailyCategory ? (
          <p className="col-span-2 -mt-2 text-xs text-zinc-500">
            En cada venta aparecerán solo los productos activos de esta categoría que estén en el menú del día. Se elegirá uno y no cambia el precio.
          </p>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-sm font-medium text-zinc-700">Mínimo a elegir</label>
              <input type="number" min={0} value={minSelect} onChange={(e) => setMinSelect(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-zinc-700">Máximo a elegir</label>
              <input type="number" min={1} value={maxSelect} onChange={(e) => setMaxSelect(e.target.value)} className={inputCls} />
            </div>
          </>
        )}
        <label className="col-span-2 flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
          <input
            type="checkbox"
            checked={usesDailyCategory || isRequired}
            onChange={(e) => setIsRequired(e.target.checked)}
            disabled={usesDailyCategory}
            className="h-4 w-4"
          />
          Obligatorio (el cliente debe elegir)
        </label>
        <label className="col-span-2 flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
          <input
            type="checkbox"
            checked={isPriceBySize}
            onChange={(e) => setIsPriceBySize(e.target.checked)}
            disabled={usesDailyCategory}
            className="h-4 w-4 accent-emerald-800"
          />
          No necesita precio base: define el precio completo por tamaño
        </label>
        {isPriceBySize && (
          <p className="col-span-2 -mt-3 text-xs text-zinc-500">
            Elige una sola opción y asigna aquí el precio completo de cada tamaño.
          </p>
        )}
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h4 className="text-sm font-bold text-zinc-800">Opciones</h4>
          {!usesDailyCategory && (
            <button onClick={addItem} className="rounded-lg bg-emerald-100 px-3 py-1.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-200">
              + Agregar opción
            </button>
          )}
        </div>
        {usesDailyCategory ? (
          <p className="rounded-lg border border-dashed border-zinc-300 p-4 text-center text-sm text-zinc-500">
            Las opciones se cargarán automáticamente según el menú del día.
          </p>
        ) : <div className="space-y-2">
          {items.map((item, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                value={item.name}
                onChange={(e) => updateItem(index, { name: e.target.value })}
                className={`${inputCls} flex-1 min-w-32`}
                placeholder={index === 0 ? 'Ej. Chico' : 'Ej. Grande'}
                style={{ fontSize: '16px', minHeight: '44px' }}
              />
              <input
                type="number"
                step="0.01"
                min={0}
                value={item.price_delta}
                onChange={(e) => updateItem(index, { price_delta: e.target.value })}
                className={`${inputCls} w-32`}
                placeholder="Precio"
                style={{ fontSize: '16px', minHeight: '44px', appearance: 'textfield', WebkitAppearance: 'textfield', MozAppearance: 'textfield' }}
              />
              <button
                onClick={() => removeItem(index)}
                className="grid h-9 w-9 place-items-center rounded-lg text-red-600 hover:bg-red-50"
                aria-label="Quitar"
              >
                🗑
              </button>
            </div>
          ))}
          {items.length === 0 && (
            <p className="rounded-lg border border-dashed border-zinc-300 p-4 text-center text-sm text-zinc-400">
              Sin opciones todavía
            </p>
          )}
        </div>}
        {!usesDailyCategory && (
          <p className="mt-1 text-xs text-zinc-500">
            Si activas “No necesita precio base”, estos importes serán el precio completo; de lo contrario, se suman como extras.
          </p>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
          Cancelar
        </button>
        <button
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          Guardar
        </button>
      </div>
    </Modal>
  )
}

interface ProductModalProps {
  initial?: Product
  categories: Category[]
  optionGroups: FullOptionGroup[]
  onClose: () => void
  onSaved: () => void
}

function ProductModal({ initial, categories, optionGroups, onClose, onSaved }: ProductModalProps): React.JSX.Element {
  const [name, setName] = useState(initial?.name ?? '')
  const [categoryId, setCategoryId] = useState<string>(initial?.category_name ? String(categories.find((c) => c.name === initial.category_name)?.id ?? '') : '')
  const [noBasePrice, setNoBasePrice] = useState(initial?.price_by_size ?? false)
  const [price, setPrice] = useState(initial && !initial.price_by_size ? String(initial.base_price) : '')
  const [priceOptionGroupId, setPriceOptionGroupId] = useState(
    initial?.price_option_group_id == null ? '' : String(initial.price_option_group_id)
  )
  const [description, setDescription] = useState(initial?.description ?? '')
  const [isActive, setIsActive] = useState(initial ? initial.is_active === 1 : true)
  const [selectedGroups, setSelectedGroups] = useState<number[]>(initial?.option_group_ids ?? [])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedId, setSavedId] = useState<number | null>(null)
  const [photoFile, setPhotoFile] = useState<{ name: string; dataUrl: string } | null>(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [photoUploading, setPhotoUploading] = useState(false)
  const photoInputRef = useRef<HTMLInputElement>(null)

  const selectedOptionGroups = optionGroups.filter((group) => selectedGroups.includes(group.id))
  const selectedPriceGroups = selectedOptionGroups.filter((group) => group.is_price_by_size)
  const selectedPriceGroup = selectedPriceGroups.find((group) => group.id === Number(priceOptionGroupId))
  const sizePriceGroupError = !selectedPriceGroup
    ? 'Marca primero el grupo de tamaños en el editor de grupos de opciones y selecciónalo aquí.'
    : selectedPriceGroup.min_select !== 1 || selectedPriceGroup.max_select !== 1
      ? 'Configura ese grupo para elegir exactamente una opción (mínimo 1 y máximo 1).'
      : selectedPriceGroup.items.length === 0
        ? 'Agrega las opciones de tamaño al grupo.'
        : selectedPriceGroup.items.some((item) => item.price_delta <= 0)
          ? 'Edita el grupo y asigna un precio mayor que cero a cada tamaño.'
          : ''

  const toggleGroup = (id: number): void => {
    const next = selectedGroups.includes(id)
      ? selectedGroups.filter((groupId) => groupId !== id)
      : [...selectedGroups, id]
    setSelectedGroups(next)
    if (priceOptionGroupId && !next.includes(Number(priceOptionGroupId))) {
      setPriceOptionGroupId('')
    } else if (!priceOptionGroupId && next.length === 1) {
      const group = optionGroups.find((optionGroup) => optionGroup.id === next[0])
      if (group?.is_price_by_size) setPriceOptionGroupId(String(next[0]))
    }
  }

  const onPickPhoto = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Formato no soportado (usa PNG, JPG o WebP)')
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('La foto debe pesar hasta 4 MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setPhotoFile({ name: file.name, dataUrl: String(reader.result) })
    reader.readAsDataURL(file)
  }

  const save = async (): Promise<void> => {
    if (!name.trim()) {
      setError('Escribe el nombre del platillo')
      return
    }
    const numericPrice = Number(price)
    if (!noBasePrice && (price === '' || !Number.isFinite(numericPrice) || numericPrice < 0)) {
      setError('Pon un precio base válido (ej. 75)')
      return
    }
    if (noBasePrice) {
      if (sizePriceGroupError) {
        setError(sizePriceGroupError)
        return
      }
    }
    if (!categoryId) {
      setError('Selecciona una categoría')
      return
    }
    setSaving(true)
    setError('')
    const body = {
      name: name.trim(),
      category_id: Number(categoryId),
      base_price: noBasePrice ? 0 : numericPrice,
      price_by_size: noBasePrice,
      price_option_group_id: noBasePrice ? Number(priceOptionGroupId) : null,
      description: description.trim(),
      is_active: isActive,
      option_group_ids: selectedGroups,
      image_path: removePhoto ? '' : undefined
    }
    try {
      let productId = initial?.id ?? savedId
      if (productId !== null && productId !== undefined) {
        await apiPut(`/api/products/${productId}`, body)
      } else {
        const created = await apiPost<{ id: number }>('/api/products', body)
        productId = created.id
        setSavedId(created.id)
      }
      if (photoFile) {
        setPhotoUploading(true)
        try {
          await apiPost(`/api/products/${productId}/photo`, { data: photoFile.dataUrl })
        } catch (err) {
          setError(
            (err instanceof Error ? err.message : 'No se pudo subir la foto') +
              '. El platillo ya se guardó; revisa la foto y presiona Guardar de nuevo.'
          )
          setPhotoUploading(false)
          return
        }
        setPhotoUploading(false)
      }
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full rounded-lg border border-zinc-300 px-3 py-2 focus:border-emerald-600 focus:outline-none'

  return (
    <Modal title={initial ? 'Editar platillo' : 'Nuevo platillo'} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-zinc-700">Nombre</label>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Ej. Guisado de res, Taco de barbacoa…" />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-zinc-700">Categoría</label>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputCls}>
            <option value="" disabled>Selecciona una categoría</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-zinc-700">Precio base ($)</label>
          <input
            type="number"
            step="0.01"
            min={0}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className={inputCls}
            placeholder="75.00"
            disabled={noBasePrice}
          />
        </div>
        <label className="col-span-2 flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
          <input
            type="checkbox"
            checked={noBasePrice}
            onChange={(e) => {
              setNoBasePrice(e.target.checked)
              setPrice('')
              if (!e.target.checked) {
                setPriceOptionGroupId('')
              } else if (!priceOptionGroupId && selectedPriceGroups.length === 1) {
                setPriceOptionGroupId(String(selectedPriceGroups[0].id))
              }
              setError('')
            }}
            className="h-4 w-4 accent-emerald-800"
          />
          Sin precio base, el precio se define por el tamaño
        </label>
        {noBasePrice && (
          <p className="col-span-2 -mt-3 text-xs text-zinc-500">
            Marca el grupo como precio por tamaño en la pestaña de grupos de opciones y selecciónalo aquí.
          </p>
        )}
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-zinc-700">Descripción (opcional)</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="Ej. Guisado del día con dos guarniciones" />
        </div>
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-zinc-700">Foto del platillo</label>
          <div className="flex items-center gap-3">
            {photoFile ? (
              <img src={photoFile.dataUrl} alt="Vista previa" className="h-20 w-20 rounded-xl object-cover" />
            ) : initial?.image_path && !removePhoto ? (
              <img src={initial.image_path} alt={initial.name} className="h-20 w-20 rounded-xl object-cover" />
            ) : (
              <div className="grid h-20 w-20 place-items-center rounded-xl bg-zinc-100 text-2xl font-black text-zinc-400">
                {name.trim().charAt(0) || '?'}
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <input ref={photoInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={onPickPhoto} className="hidden" />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:border-emerald-600"
              >
                {photoFile ? 'Cambiar foto' : initial?.image_path && !removePhoto ? 'Cambiar foto' : 'Subir foto'}
              </button>
              {photoFile || (initial?.image_path && !removePhoto) ? (
                <button
                  type="button"
                  onClick={() => {
                    if (photoFile) {
                      setPhotoFile(null)
                    } else {
                      setRemovePhoto(true)
                    }
                  }}
                  className="text-left text-xs text-red-600 hover:underline"
                >
                  {photoFile ? 'No usar esta foto' : 'Quitar foto'}
                </button>
              ) : (
                (photoFile || removePhoto) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoFile(null)
                      setRemovePhoto(false)
                    }}
                    className="text-left text-xs text-zinc-500 hover:underline"
                  >
                    Usar ninguna
                  </button>
                )
              )}
            </div>
            <span className="text-xs text-zinc-400">PNG, JPG o WebP · hasta 4 MB</span>
          </div>
        </div>
        <div className="col-span-2">
          <label className="mb-1 block text-sm font-medium text-zinc-700">Opciones que se le ofrecen al venderlo</label>
          {optionGroups.length === 0 ? (
            <p className="text-sm text-zinc-400">
              Aún no hay grupos de opciones. Crea algunos desde la pestaña «Grupos de opciones».
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {optionGroups.map((g) => {
                const selected = selectedGroups.includes(g.id)
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGroup(g.id)}
                    className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                      selected
                        ? 'border-emerald-700 bg-emerald-800 text-white'
                        : 'border-zinc-300 text-zinc-600 hover:border-emerald-600'
                    }`}
                  >
                    {g.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>
        {noBasePrice && (
          <div className="col-span-2">
            <label className="mb-1 block text-sm font-medium text-zinc-700">Grupo que define el precio por tamaño</label>
            <select
              value={priceOptionGroupId}
              onChange={(e) => setPriceOptionGroupId(e.target.value)}
              className={inputCls}
            >
              <option value="">Selecciona el grupo de tamaños</option>
              {selectedPriceGroups.map((group) => (
                <option key={group.id} value={group.id}>{group.name}</option>
              ))}
            </select>
            {sizePriceGroupError && (
              <p className="mt-1 text-xs text-amber-700" role="status">
                {sizePriceGroupError}
              </p>
            )}
          </div>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4" />
          Disponible para vender
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
          Cancelar
        </button>
        <button
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {photoUploading ? 'Subiendo foto…' : 'Guardar'}
        </button>
      </div>
    </Modal>
  )
}

interface Props {
  onNotice: (message: string) => void
}

export default function CatalogScreen({ onNotice }: Props): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('platillos')
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [optionGroups, setOptionGroups] = useState<FullOptionGroup[]>([])
  const [categoryModal, setCategoryModal] = useState<null | { editing?: Category }>(null)
  const [productModal, setProductModal] = useState<null | { editing?: Product }>(null)
  const [groupModal, setGroupModal] = useState<null | { editing?: FullOptionGroup }>(null)
  const [confirmAction, setConfirmAction] = useState<null | ConfirmAction>(null)

  const load = useCallback(async (): Promise<void> => {
    const [cats, prods, groups] = await Promise.all([
      apiGet<Category[]>('/api/categories'),
      apiGet<Product[]>('/api/products'),
      apiGet<FullOptionGroup[]>('/api/option-groups')
    ])
    setCategories(cats)
    setProducts(prods)
    setOptionGroups(groups)
  }, [])

  useEffect(() => {
    load().catch(() => onNotice('No se pudo cargar el catálogo'))
  }, [load, onNotice])

  const moveCategory = async (index: number, dir: -1 | 1): Promise<void> => {
    const next = [...categories]
    const target = index + dir
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    setCategories(next)
    try {
      const sorted = await apiPut<Category[]>('/api/categories/reorder', { ids: next.map((c) => c.id) })
      setCategories(sorted)
    } catch {
      load()
    }
  }

  const deleteCategory = (cat: Category): void => {
    setConfirmAction({
      title: 'Eliminar categoría',
      message: `¿Eliminar la categoría «${cat.name}»?`,
      onConfirm: async () => {
        try {
          await apiDelete(`/api/categories/${cat.id}`)
          onNotice('Categoría eliminada')
          await load()
        } catch (err) {
          onNotice(err instanceof Error ? err.message : 'No se pudo eliminar')
        }
      }
    })
  }

  const deleteProduct = (product: Product): void => {
    setConfirmAction({
      title: 'Eliminar platillo',
      message: `¿Eliminar «${product.name}» del catálogo? Se quitará también del menú del día y del historial.`,
      onConfirm: async () => {
        const original = [...products]
        setProducts((prev) => prev.filter((p) => p.id !== product.id))
        try {
          await apiDelete(`/api/products/${product.id}`)
          onNotice('Platillo eliminado')
        } catch (err) {
          setProducts(original)
          onNotice(err instanceof Error ? err.message : 'No se pudo eliminar')
        }
      }
    })
  }

  const toggleProductActive = async (product: Product): Promise<void> => {
    await apiPut(`/api/products/${product.id}`, { is_active: product.is_active === 1 ? false : true })
    load()
  }

  const deleteGroup = (group: FullOptionGroup): void => {
    setConfirmAction({
      title: 'Eliminar grupo',
      message: `¿Eliminar el grupo «${group.name}»? Se quitará de todos los platillos que lo usan.`,
      onConfirm: async () => {
        try {
          await apiDelete(`/api/option-groups/${group.id}`)
          onNotice('Grupo de opciones eliminado')
          await load()
        } catch (err) {
          onNotice(err instanceof Error ? err.message : 'No se pudo eliminar')
        }
      }
    })
  }

  const groupOwnerName = (groupId: number): string =>
    optionGroups.find((g) => g.id === groupId)?.name ?? ''

  const productsByCategory = (catId: number | null): Product[] =>
    products
      .filter((p) => (catId === null ? !p.category_name : categories.find((c) => c.name === p.category_name)?.id === catId))
      .sort((a, b) => a.sort - b.sort)

  const subtabCls = (active: boolean): string =>
    `px-4 py-2 text-sm font-semibold rounded-full transition ${
      active ? 'bg-emerald-800 text-white' : 'text-zinc-600 hover:bg-zinc-100'
    }`

  return (
    <div className="flex h-full flex-col overflow-hidden p-6">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-2">
          <button className={subtabCls(tab === 'platillos')} onClick={() => setTab('platillos')}>
            Platillos y productos
          </button>
          <button className={subtabCls(tab === 'grupos')} onClick={() => setTab('grupos')}>
            Grupos de opciones
          </button>
          <button className={subtabCls(tab === 'categorias')} onClick={() => setTab('categorias')}>
            Categorías
          </button>
        </div>
        <button
          onClick={() => {
            if (tab === 'platillos') setProductModal({})
            else if (tab === 'grupos') setGroupModal({})
            else setCategoryModal({})
          }}
          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
        >
          + Agregar
        </button>
      </div>

      <div className="pos-card flex-1 overflow-y-auto" data-tone={tab === 'platillos' ? 0 : tab === 'grupos' ? 1 : 2}>
        {tab === 'platillos' && (
          <div className="space-y-6">
            {productsByCategory(null).length > 0 && <div>
              <h3 className="pos-cat-title">Categoría pendiente</h3>
              {productsByCategory(null).length === 0 && <p className="text-sm text-zinc-300">Nada aquí</p>}
              {productsByCategory(null).map((p) => (
                <ProductRow key={p.id} product={p} groupOwnerName={groupOwnerName}
                  onEdit={() => setProductModal({ editing: p })}
                  onDelete={() => deleteProduct(p)}
                  onToggle={() => toggleProductActive(p)} />
              ))}
            </div>}
            {categories.map((cat) => (
              <div key={cat.id}>
                <h3 className="pos-cat-title">{cat.name}</h3>
                {productsByCategory(cat.id).map((p) => (
                  <ProductRow key={p.id} product={p} groupOwnerName={groupOwnerName}
                    onEdit={() => setProductModal({ editing: p })}
                    onDelete={() => deleteProduct(p)}
                    onToggle={() => toggleProductActive(p)} />
                ))}
              </div>
            ))}
          </div>
        )}

        {tab === 'grupos' && (
          <div className="grid gap-3 md:grid-cols-2">
            {optionGroups.length === 0 && (
              <p className="col-span-2 text-sm text-zinc-400">Aún no hay grupos de opciones.</p>
            )}
            {optionGroups.map((g) => (
              <div key={g.id} className="pos-row p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-zinc-800">{g.name}</div>
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {g.source_category_id !== null
                        ? `Obligatorio · elige 1 de «${categories.find((category) => category.id === g.source_category_id)?.name ?? 'categoría'}» del menú del día`
                        : `${g.is_required === 1 ? 'Obligatorio · ' : 'Opcional · '}elegir entre ${g.min_select} y ${g.max_select} · ${g.items.length} opciones`}
                      {g.is_price_by_size && <span className="font-semibold text-emerald-700"> · Define precio por tamaño</span>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {g.items.map((item) => (
                        <span key={item.id} className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">
                          {item.name}
                          {item.price_delta > 0 ? ` +${fmtMoney(item.price_delta)}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => setGroupModal({ editing: g })} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Editar">
                      ✎
                    </button>
                    <button onClick={() => deleteGroup(g)} className="rounded-lg p-1.5 text-red-600 hover:bg-red-50" aria-label="Eliminar">
                      🗑
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'categorias' && (
          <div className="max-w-2xl space-y-2">
            {categories.length === 0 && <p className="text-sm text-zinc-400">Aún no hay categorías.</p>}
            {categories.map((cat, index) => (
              <div key={cat.id} className="pos-row flex items-center gap-2 px-4 py-3">
                <div className="flex flex-col">
                  <button
                    onClick={() => moveCategory(index, -1)}
                    disabled={index === 0}
                    className="text-xs text-zinc-400 hover:text-emerald-700 disabled:opacity-30"
                    aria-label="Subir"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => moveCategory(index, 1)}
                    disabled={index === categories.length - 1}
                    className="text-xs text-zinc-400 hover:text-emerald-700 disabled:opacity-30"
                    aria-label="Bajar"
                  >
                    ↓
                  </button>
                </div>
                <span className="flex-1 font-semibold text-zinc-800">{cat.name}</span>
                <span className="text-xs text-zinc-400">
                  {products.filter((p) => categories.find((c) => c.name === p.category_name)?.id === cat.id).length} platillos
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cat.is_daily_menu === 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                  {cat.is_daily_menu === 0 ? 'Permanente' : 'Menú diario'}
                </span>
                <button onClick={() => setCategoryModal({ editing: cat })} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Editar">
                  ✎
                </button>
                <button onClick={() => deleteCategory(cat)} className="rounded-lg p-1.5 text-red-600 hover:bg-red-50" aria-label="Eliminar">
                  🗑
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {categoryModal && (
        <CategoryModal
          initial={categoryModal.editing}
          onClose={() => setCategoryModal(null)}
          onSaved={() => {
            onNotice('Categoría guardada')
            load()
          }}
        />
      )}
      {productModal && (
        <ProductModal
          initial={productModal.editing}
          categories={categories}
          optionGroups={optionGroups}
          onClose={() => setProductModal(null)}
          onSaved={() => {
            onNotice('Platillo guardado')
            load()
          }}
        />
      )}
      {groupModal && (
        <OptionGroupModal
          initial={groupModal.editing}
          categories={categories}
          onClose={() => setGroupModal(null)}
          onSaved={() => {
            onNotice('Grupo de opciones guardado')
            load()
          }}
        />
      )}
      {confirmAction && (
        <Modal title={confirmAction.title} onClose={() => setConfirmAction(null)} tone="red">
          <p className="text-sm text-zinc-600">{confirmAction.message}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setConfirmAction(null)} className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
              Cancelar
            </button>
            <button
              onClick={async () => {
                setConfirmAction(null)
                await confirmAction.onConfirm()
              }}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500"
            >
              Confirmar
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

interface ProductRowProps {
  product: Product
  groupOwnerName: (id: number) => string
  onEdit: () => void
  onDelete: () => void
  onToggle: () => void
}

function ProductRow({ product, groupOwnerName, onEdit, onDelete, onToggle }: ProductRowProps): React.JSX.Element {
  return (
    <div className={`pos-row mb-2 flex items-center gap-3 px-4 py-3 ${product.is_active === 1 ? '' : 'opacity-60'}`}>
      <div className="flex-1">
        <div className="font-semibold text-zinc-800">{product.name}</div>
        <div className="text-xs text-zinc-500">
          {product.option_group_ids.length > 0
            ? `Opciones: ${product.option_group_ids.map(groupOwnerName).join(' · ')}`
            : 'Sin opciones'}
          {product.description ? ` · ${product.description}` : ''}
        </div>
      </div>
      <span className="pos-price pos-price--sm">
        {product.price_by_size ? 'Por tamaño' : fmtMoney(product.base_price)}
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-full px-3 py-1 text-xs font-bold ${product.is_active === 1 ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-200 text-zinc-600'}`}
      >
        {product.is_active === 1 ? 'Activo' : 'Inactivo'}
      </button>
      <button type="button" onClick={onEdit} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Editar">
        ✎
      </button>
      <button type="button" onClick={onDelete} className="rounded-lg p-1.5 text-red-600 hover:bg-red-50" aria-label="Eliminar">
        🗑
      </button>
    </div>
  )
}