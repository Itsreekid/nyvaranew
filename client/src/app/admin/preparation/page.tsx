"use client";

import React, { useState, useEffect, useMemo } from "react";
import Image from "next/image";
import type { OrderWithItems } from "../orders/page";
import { showAdminSuccess } from '@/lib/admin-success';
import { showAdminError } from '@/lib/admin-error';
import { ChevronDown, ChevronRight, Trash2, X, ZoomIn } from 'lucide-react';

type Urgency = 'new' | 'standard' | 'urgent';

type GroupedProduct = {
  productId: string;
  productName: string;
  productImage: string;
  totalQuantity: number;
  hasUrgent: boolean;
  items: {
    orderId: string;
    customerName: string | null;
    phone: string | null;
    quantity: number;
    colorName: string | null;
    colorHex1: string | null;
    colorHex2: string | null;
    colorImage: string | null;
    order: OrderWithItems;
    urgency: Urgency;
  }[];
};

export default function StockPreparationPage() {
  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [enlargedImage, setEnlargedImage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  useEffect(() => {
    fetchOrders();
  }, []);

  const fetchOrders = async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/orders?status=confirmed&pageSize=100");
      if (response.ok) {
        const json = await response.json();
        const pendingOrders = (json.data || []).filter((o: OrderWithItems) => !o.cosmos_barcode);
        setOrders(pendingOrders);
      }
    } catch (error) {
      console.error("Failed to fetch preparation items:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const groupedProducts = useMemo(() => {
    const map = new Map<string, GroupedProduct>();
    
    orders.forEach(order => {
      order.order_items?.forEach(item => {
        if (!item.products) return;
        const pid = item.product_id;
        
        if (!map.has(pid)) {
          map.set(pid, {
            productId: pid,
            productName: item.products.title,
            productImage: item.products.image_url || '',
            totalQuantity: 0,
            hasUrgent: false,
            items: []
          });
        }
        
        const group = map.get(pid)!;
        group.totalQuantity += (item.quantity || 1);
        
        // Find specific color image and name if available
        let colorImage = item.products.image_url;
        let colorName = item.selected_color_name;
        
        if (item.products.color_options) {
          try {
            const parsedColorOptions = typeof item.products.color_options === 'string'
              ? JSON.parse(item.products.color_options)
              : item.products.color_options;
              
            if (Array.isArray(parsedColorOptions)) {
              const colorOpt = parsedColorOptions.find((c: any) => {
                if (item.selected_color_name && c.name) return item.selected_color_name === c.name;
                return item.selected_color_hex1 === c.hex1 && (item.selected_color_hex2 || null) === (c.hex2 || null);
              });
              if (colorOpt) {
                if (colorOpt.image_url) colorImage = colorOpt.image_url;
                if (!colorName && colorOpt.name) colorName = colorOpt.name;
              }
            }
          } catch (e) {
            console.error('Failed to parse color_options', e);
          }
        }
        
        let urgency: Urgency = 'standard';
        if (order.created_at) {
          const diffHours = (new Date().getTime() - new Date(order.created_at).getTime()) / (1000 * 60 * 60);
          if (diffHours > 48) urgency = 'urgent';
          else if (diffHours < 24) urgency = 'new';
        }
        
        if (urgency === 'urgent') group.hasUrgent = true;
    
        group.items.push({
          orderId: order.id,
          customerName: order.customer_name,
          phone: order.phone,
          quantity: item.quantity || 1,
          colorName: colorName,
          colorHex1: item.selected_color_hex1,
          colorHex2: item.selected_color_hex2,
          colorImage: colorImage,
          order: order,
          urgency
        });
      });
    });
    
    // Sort groups by putting groups with urgent items first, then sort items within each group
    const groupsArray = Array.from(map.values());
    groupsArray.sort((a, b) => (a.hasUrgent === b.hasUrgent ? 0 : a.hasUrgent ? -1 : 1));
    groupsArray.forEach(group => {
      group.items.sort((a, b) => {
        const uVal = (u: Urgency) => (u === 'urgent' ? 0 : u === 'standard' ? 1 : 2);
        const diff = uVal(a.urgency) - uVal(b.urgency);
        if (diff !== 0) return diff;
        // if same urgency, sort by date (older first)
        const dateA = a.order.created_at ? new Date(a.order.created_at).getTime() : 0;
        const dateB = b.order.created_at ? new Date(b.order.created_at).getTime() : 0;
        return dateA - dateB;
      });
    });
    
    return groupsArray;
  }, [orders]);

  const toggleGroupExpand = (productId: string) => {
    const next = new Set(expandedGroups);
    if (next.has(productId)) {
      next.delete(productId);
    } else {
      next.add(productId);
    }
    setExpandedGroups(next);
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(new Set(orders.map((o) => o.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelectGroup = (group: GroupedProduct, checked: boolean) => {
    const next = new Set(selectedIds);
    group.items.forEach(item => {
      if (checked) next.add(item.orderId);
      else next.delete(item.orderId);
    });
    setSelectedIds(next);
  };

  const handleSelectOrder = (orderId: string, checked: boolean) => {
    const next = new Set(selectedIds);
    if (checked) next.add(orderId);
    else next.delete(orderId);
    setSelectedIds(next);
  };

  const handleDispatch = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`Envoyer ${selectedIds.size} commande(s) à Cosmos ?`)) return;
    
    setIsSubmitting(true);

    try {
      const selectedOrders = orders.filter(o => selectedIds.has(o.id)).map(order => ({
        id: order.id,
        customer_name: order.customer_name,
        phone: order.phone,
        address: order.address,
        city: order.city,
        total_price: order.total_price,
        order_items: order.order_items?.map(item => ({
          quantity: item.quantity,
          products: { title: item.products?.title },
        })),
      }));
      
      const response = await fetch("/api/admin/cosmos-dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orders: selectedOrders }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "L'envoi a échoué");
      }

      const failedIds = data.failed ? data.failed.map((f: any) => f.id) : [];
      setOrders((prev) => prev.filter((o) => !selectedIds.has(o.id) || failedIds.includes(o.id)));
      setSelectedIds(new Set(failedIds));
      
      if (failedIds.length > 0) {
        showAdminError(`${failedIds.length} commande(s) n'ont pas pu être envoyées.`);
      } else {
        showAdminSuccess("Commandes envoyées à Cosmos avec succès !");
      }
    } catch (error: any) {
      console.error(error);
      showAdminError(error.message || "Une erreur est survenue lors de l'envoi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Removed orders are archived, never erased: sales figures and customer history stay correct,
  // and the order can be restored from Commandes > Archives. Nothing is sent to Cosmos.
  const handleRemove = async (ids: string[]) => {
    if (ids.length === 0 || isSubmitting || isRemoving) return;
    const name = ids.length === 1 ? orders.find(o => o.id === ids[0])?.customer_name : null;
    if (!confirm(`Supprimer ${name ? `la commande de ${name}` : `${ids.length} commande(s)`} de la préparation ?\n\nRien ne sera envoyé à Cosmos. Vous pourrez la retrouver dans Commandes > Archives.`)) return;

    setIsRemoving(true);
    try {
      const response = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, archived: true }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'La suppression a échoué.');
      }
      setOrders(prev => prev.filter(o => !ids.includes(o.id)));
      setSelectedIds(prev => new Set([...prev].filter(id => !ids.includes(id))));
      showAdminSuccess(`${ids.length} commande(s) supprimée(s) de la préparation.`);
    } catch (error) {
      showAdminError(error instanceof Error ? error.message : 'La suppression a échoué.');
    } finally {
      setIsRemoving(false);
    }
  };

  if (isLoading) {
    return <div className="p-4 md:p-8 text-gray-500 animate-pulse">Chargement des produits à préparer...</div>;
  }

  const isAllSelected = orders.length > 0 && selectedIds.size === orders.length;
  const isIndeterminate = selectedIds.size > 0 && selectedIds.size < orders.length;

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-4 md:space-y-6">
      {/* --- Image Enlargement Modal --- */}
      {enlargedImage && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" 
          onClick={() => setEnlargedImage(null)}
        >
          <button 
            className="absolute top-6 right-6 text-white hover:text-gray-300 p-2 bg-black/50 rounded-full" 
            onClick={() => setEnlargedImage(null)}
          >
            <X size={28} />
          </button>
          <div className="relative w-full max-w-3xl h-[80vh]" onClick={(e) => e.stopPropagation()}>
            <Image
              src={enlargedImage}
              alt="Produit agrandi"
              fill
              className="object-contain"
              sizes="100vw"
            />
          </div>
        </div>
      )}

      {/* --- Header --- */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 md:mb-6 gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900 tracking-tight">Préparation des Stocks</h1>
          <p className="text-sm text-gray-500 mt-1">
            Groupé par produit. Sélectionnez les commandes confirmées pour les expédier via Cosmos.
          </p>
        </div>
        
        <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
          <button
            onClick={fetchOrders}
            disabled={isSubmitting || isRemoving}
            className="w-full sm:w-auto whitespace-nowrap justify-center px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium shadow-sm hover:bg-gray-200 transition-all flex items-center gap-2 disabled:opacity-50"
          >
            Actualiser
          </button>

          <button
            onClick={() => handleRemove([...selectedIds])}
            disabled={selectedIds.size === 0 || isSubmitting || isRemoving}
            className="w-full sm:w-auto whitespace-nowrap justify-center px-4 py-2.5 bg-white text-red-600 border border-red-200 rounded-lg font-medium shadow-sm hover:bg-red-50 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 size={16} /> {isRemoving ? 'Suppression...' : `Supprimer (${selectedIds.size})`}
          </button>

          <button
            onClick={handleDispatch}
            disabled={selectedIds.size === 0 || isSubmitting || isRemoving}
            className="w-full sm:w-auto whitespace-nowrap justify-center px-5 py-2.5 bg-green-600 text-white rounded-lg font-medium shadow-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-green-700 transition-all flex items-center gap-2"
          >
            {isSubmitting ? (
              "Envoi en cours..."
            ) : (
              `Confirmer (${selectedIds.size})`
            )}
          </button>
        </div>
      </div>

      {/* --- Main Content --- */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        
        {/* DESKTOP TABLE */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="p-4 w-12 text-center">
                <input
                  type="checkbox"
                  className="rounded border-gray-300 text-nyvara-gold focus:ring-nyvara-gold w-4 h-4 cursor-pointer transition-colors"
                  checked={isAllSelected}
                  ref={(input) => {
                    if (input) input.indeterminate = isIndeterminate;
                  }}
                  onChange={handleSelectAll}
                />
              </th>
              <th className="p-4 w-12"></th> {/* Expand icon */}
              <th className="p-4 font-semibold text-gray-600 text-sm">Produit Principal</th>
              <th className="p-4 font-semibold text-gray-600 text-sm">Commandes en attente</th>
              <th className="p-4 font-semibold text-gray-600 text-sm">Quantité à préparer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {groupedProducts.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-12 text-center text-gray-500">
                  Aucun produit en attente de préparation.
                </td>
              </tr>
            ) : (
              groupedProducts.map((group) => {
                const isExpanded = expandedGroups.has(group.productId);
                
                // Group selection state
                const allGroupSelected = group.items.every(i => selectedIds.has(i.orderId));
                const someGroupSelected = group.items.some(i => selectedIds.has(i.orderId));
                const isGroupIndeterminate = someGroupSelected && !allGroupSelected;

                return (
                  <React.Fragment key={group.productId}>
                    {/* --- Product Group Row --- */}
                    <tr className={`hover:bg-gray-50 transition-colors ${isExpanded ? 'bg-gray-50' : ''}`}>
                      <td className="p-4 text-center">
                        <input
                          type="checkbox"
                          className="rounded border-gray-300 text-nyvara-gold focus:ring-nyvara-gold w-4 h-4 cursor-pointer transition-colors"
                          checked={allGroupSelected}
                          ref={(input) => {
                            if (input) input.indeterminate = isGroupIndeterminate;
                          }}
                          onChange={(e) => handleSelectGroup(group, e.target.checked)}
                        />
                      </td>
                      <td className="p-4 text-center">
                        <button 
                          onClick={() => toggleGroupExpand(group.productId)}
                          className="p-1 rounded-md hover:bg-gray-200 text-gray-500 transition-colors"
                        >
                          {isExpanded ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
                        </button>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-4">
                          <div 
                            className="relative w-14 h-14 rounded-md bg-gray-100 overflow-hidden border border-gray-200 cursor-pointer group/img"
                            onClick={() => {
                              if (group.productImage) setEnlargedImage(group.productImage);
                            }}
                          >
                            {group.productImage ? (
                              <>
                                <Image
                                  src={group.productImage}
                                  alt={group.productName}
                                  fill
                                  className="object-cover group-hover/img:scale-110 transition-transform duration-300"
                                  sizes="56px"
                                />
                                <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/10 transition-colors flex items-center justify-center">
                                  <ZoomIn className="text-white opacity-0 group-hover/img:opacity-100 drop-shadow-md" size={16} />
                                </div>
                              </>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-400 text-xs">Img</div>
                            )}
                          </div>
                          <span className="text-sm font-bold text-gray-900 flex items-center gap-2">
                            {group.productName}
                            {group.hasUrgent && <span title="Contient des commandes urgentes en retard">⚠️</span>}
                          </span>
                        </div>
                      </td>
                      <td className="p-4 text-sm text-gray-600">
                        {group.items.length} client(s)
                      </td>
                      <td className="p-4 text-sm font-medium text-nyvara-gold">
                        {group.totalQuantity} article(s)
                      </td>
                    </tr>

                    {/* --- Expanded Orders Row --- */}
                    {isExpanded && (
                      <tr>
                        <td colSpan={5} className="p-0 border-b border-gray-200">
                          <div className="bg-gray-50/50 p-2 sm:p-4 sm:pl-20 shadow-inner overflow-x-auto">
                            <table className="w-full text-left text-sm min-w-[500px]">
                              <thead>
                                <tr className="text-gray-500 border-b border-gray-200/60">
                                  <th className="pb-2">Sélection</th>
                                  <th className="pb-2">Couleur & Image</th>
                                  <th className="pb-2">Client</th>
                                  <th className="pb-2">Date Commande</th>
                                  <th className="pb-2 text-right pr-4">Quantité</th>
                                  <th className="pb-2 w-12"><span className="sr-only">Supprimer</span></th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-200/60">
                                {group.items.map((item, idx) => {
                                  const isChecked = selectedIds.has(item.orderId);
                                  
                                  let rowBg = 'hover:bg-white';
                                  if (item.urgency === 'urgent') rowBg = 'bg-red-50 hover:bg-red-100';
                                  else if (item.urgency === 'new') rowBg = 'bg-[#DAFBF3] hover:bg-[#c2efe5]';
                                  
                                  return (
                                    <tr key={`${item.orderId}-${idx}`} className={`transition-colors ${rowBg}`}>
                                      <td className="py-3 text-center">
                                        <input
                                          type="checkbox"
                                          className="rounded border-gray-300 text-nyvara-gold focus:ring-nyvara-gold w-4 h-4 cursor-pointer transition-colors"
                                          checked={isChecked}
                                          onChange={(e) => handleSelectOrder(item.orderId, e.target.checked)}
                                        />
                                      </td>
                                      <td className="py-3 flex items-center gap-3">
                                        <div 
                                          className="relative w-10 h-10 rounded border border-gray-200 bg-white overflow-hidden cursor-pointer group/img"
                                          onClick={() => {
                                            if (item.colorImage) setEnlargedImage(item.colorImage);
                                          }}
                                        >
                                          {item.colorImage ? (
                                            <>
                                              <Image 
                                                src={item.colorImage} 
                                                alt={item.colorName || 'Couleur'} 
                                                fill 
                                                className="object-cover group-hover/img:scale-110 transition-transform" 
                                              />
                                              <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/10 transition-colors flex items-center justify-center">
                                                <ZoomIn className="text-white opacity-0 group-hover/img:opacity-100 drop-shadow-md" size={14} />
                                              </div>
                                            </>
                                          ) : (
                                            <div className="w-full h-full bg-gray-100" />
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                          {item.colorHex1 && (
                                            <div 
                                              className="w-3 h-3 rounded-full border border-gray-300 shadow-sm shrink-0" 
                                              style={{ 
                                                background: item.colorHex2 
                                                  ? `linear-gradient(135deg, ${item.colorHex1} 50%, ${item.colorHex2} 50%)` 
                                                  : item.colorHex1 
                                              }} 
                                            />
                                          )}
                                          <span className="font-medium text-gray-800">{item.colorName || 'Standard'}</span>
                                        </div>
                                      </td>
                                      <td className="py-3">
                                        <div className="font-medium text-gray-900">{item.customerName}</div>
                                        <div className="text-xs text-gray-500">{item.phone}</div>
                                      </td>
                                      <td className="py-3 font-medium text-gray-600">
                                        <div className="flex items-center gap-2">
                                          {new Date(item.order.created_at || '').toLocaleDateString('fr-FR', {
                                            day: '2-digit', month: 'short', year: 'numeric'
                                          })}
                                          {item.urgency === 'urgent' && <span title="En retard (> 48h)">⚠️</span>}
                                        </div>
                                      </td>
                                      <td className="py-3 text-right pr-4 font-bold text-gray-900">{item.quantity}</td>
                                      <td className="py-3 pr-2 text-center">
                                        <button
                                          type="button"
                                          title="Supprimer de la préparation"
                                          aria-label={`Supprimer la commande de ${item.customerName ?? 'ce client'}`}
                                          disabled={isSubmitting || isRemoving}
                                          onClick={() => handleRemove([item.orderId])}
                                          className="p-2 rounded-md text-red-600 hover:bg-red-100 transition-colors disabled:opacity-50"
                                        >
                                          <Trash2 size={16} />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
        </div>

        {/* MOBILE CARDS */}
        <div className="block md:hidden divide-y divide-gray-100">
          <div className="p-4 bg-gray-50 flex items-center justify-between border-b border-gray-200">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-gray-300 text-nyvara-gold focus:ring-nyvara-gold w-4 h-4"
                checked={isAllSelected}
                ref={(input) => {
                  if (input) input.indeterminate = isIndeterminate;
                }}
                onChange={handleSelectAll}
              />
              <span className="text-sm font-medium text-gray-700">Tout sélectionner</span>
            </label>
          </div>

          {groupedProducts.length === 0 ? (
            <div className="p-12 text-center text-gray-500">
              Aucun produit en attente de préparation.
            </div>
          ) : (
            groupedProducts.map((group) => {
              const isExpanded = expandedGroups.has(group.productId);
              const allGroupSelected = group.items.every(i => selectedIds.has(i.orderId));
              const someGroupSelected = group.items.some(i => selectedIds.has(i.orderId));
              const isGroupIndeterminate = someGroupSelected && !allGroupSelected;

              return (
                <div key={`mobile-${group.productId}`} className="flex flex-col">
                  {/* Group Header Card */}
                  <div className={`p-4 flex items-start gap-3 transition-colors ${isExpanded ? 'bg-gray-50' : 'bg-white'}`}>
                    <div className="pt-1">
                      <input
                        type="checkbox"
                        className="rounded border-gray-300 text-nyvara-gold focus:ring-nyvara-gold w-4 h-4 cursor-pointer"
                        checked={allGroupSelected}
                        ref={(input) => {
                          if (input) input.indeterminate = isGroupIndeterminate;
                        }}
                        onChange={(e) => handleSelectGroup(group, e.target.checked)}
                      />
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <div className="flex items-center gap-3 mb-2">
                          <div 
                            className="relative w-12 h-12 rounded-md bg-gray-100 border border-gray-200 shrink-0"
                            onClick={() => group.productImage && setEnlargedImage(group.productImage)}
                          >
                            {group.productImage ? (
                              <Image src={group.productImage} alt={group.productName} fill className="object-cover" sizes="48px" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-400 text-[10px]">Img</div>
                            )}
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-gray-900 leading-tight flex items-center gap-2">
                              {group.productName}
                              {group.hasUrgent && <span>⚠️</span>}
                            </h3>
                            <div className="text-xs text-gray-500 mt-1">{group.items.length} client(s)</div>
                          </div>
                        </div>
                        <button 
                          onClick={() => toggleGroupExpand(group.productId)}
                          className="p-1.5 bg-gray-100 rounded-md text-gray-500"
                        >
                          {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                        </button>
                      </div>
                      <div className="mt-1">
                        <span className="inline-flex items-center px-2 py-1 rounded bg-orange-50 text-nyvara-gold text-xs font-semibold">
                          {group.totalQuantity} article(s) à préparer
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Orders for Mobile */}
                  {isExpanded && (
                    <div className="bg-gray-50 border-t border-gray-100">
                      <div className="divide-y divide-gray-200/60">
                        {group.items.map((item, idx) => {
                          const isChecked = selectedIds.has(item.orderId);
                          
                          let cardBg = '';
                          if (item.urgency === 'urgent') cardBg = 'bg-red-50';
                          else if (item.urgency === 'new') cardBg = 'bg-[#DAFBF3]';
                          
                          return (
                            <div key={`mobile-order-${item.orderId}-${idx}`} className={`p-4 pl-6 flex items-start gap-3 ${cardBg}`}>
                              <div className="pt-1">
                                <input
                                  type="checkbox"
                                  className="rounded border-gray-300 text-nyvara-gold focus:ring-nyvara-gold w-4 h-4 cursor-pointer"
                                  checked={isChecked}
                                  onChange={(e) => handleSelectOrder(item.orderId, e.target.checked)}
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex justify-between items-start mb-2">
                                  <div>
                                    <div className="font-semibold text-sm text-gray-900">{item.customerName}</div>
                                    <div className={`text-xs font-medium mt-0.5 flex items-center gap-1 ${item.urgency === 'urgent' ? 'text-red-600' : 'text-sky-500'}`}>
                                      {new Date(item.order.created_at || '').toLocaleDateString('fr-FR', {
                                        day: '2-digit', month: 'short', year: 'numeric'
                                      })}
                                      {item.urgency === 'urgent' && <span>⚠️</span>}
                                    </div>
                                    <div className="text-xs text-gray-500 mt-0.5">{item.phone}</div>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <div className="text-sm font-bold text-gray-900 whitespace-nowrap bg-white px-2 py-1 rounded border border-gray-200 shadow-sm">
                                      Qté: {item.quantity}
                                    </div>
                                    <button
                                      type="button"
                                      aria-label={`Supprimer la commande de ${item.customerName ?? 'ce client'}`}
                                      disabled={isSubmitting || isRemoving}
                                      onClick={() => handleRemove([item.orderId])}
                                      className="p-3 rounded-md text-red-600 hover:bg-red-100 transition-colors disabled:opacity-50"
                                    >
                                      <Trash2 size={18} />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 mt-2 bg-white p-2 rounded border border-gray-100">
                                  <div 
                                    className="relative w-8 h-8 rounded border border-gray-200 overflow-hidden shrink-0"
                                    onClick={() => item.colorImage && setEnlargedImage(item.colorImage)}
                                  >
                                    {item.colorImage ? <Image src={item.colorImage} alt={item.colorName || 'Couleur'} fill className="object-cover" /> : <div className="w-full h-full bg-gray-100" />}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    {item.colorHex1 && (
                                      <div 
                                        className="w-2.5 h-2.5 rounded-full border border-gray-300 shrink-0" 
                                        style={{ 
                                          background: item.colorHex2 
                                            ? `linear-gradient(135deg, ${item.colorHex1} 50%, ${item.colorHex2} 50%)` 
                                            : item.colorHex1 
                                        }} 
                                      />
                                    )}
                                    <span className="text-xs font-medium text-gray-700">{item.colorName || 'Standard'}</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
