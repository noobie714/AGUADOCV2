import type { FastifyPluginAsync } from 'fastify';
import { productUpdateSchema } from '@aguadoc/shared';
import { prisma } from '../lib/prisma.js';
import { mapProduct } from '../lib/mappers.js';
import { requireAdmin } from '../plugins/auth.js';
import { getDeliveryFeeCentavos } from '../services/settings.service.js';
import { notFound } from '../lib/errors.js';

export const catalogRoutes: FastifyPluginAsync = async (app) => {
  app.get('/products', async () => {
    const products = await prisma.product.findMany({
      where: { active: true },
      orderBy: [{ kind: 'asc' }, { shape: 'asc' }],
    });
    const deliveryFeeCentavos = await getDeliveryFeeCentavos();
    return { products: products.map(mapProduct), deliveryFeeCentavos };
  });

  app.get('/products/all', { preHandler: requireAdmin() }, async () => {
    const products = await prisma.product.findMany({ orderBy: { name: 'asc' } });
    return { products: products.map(mapProduct) };
  });

  app.patch('/products/:id', { preHandler: requireAdmin() }, async (request) => {
    const { id } = request.params as { id: string };
    const body = productUpdateSchema.parse(request.body);
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw notFound('Product not found');
    const product = await prisma.product.update({ where: { id }, data: body });
    return { product: mapProduct(product) };
  });
};
