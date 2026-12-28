import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  myPhotosSchema,
  photoOrderSchema,
  photoUploadRequestSchema,
  photoUploadSchema,
} from '@nearby/contracts';
import { z } from 'zod';
import { AppError } from '../../common/http/app-error.js';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { PhotosService } from './photos.service.js';

const photoParams = z.object({ id: z.uuid() });
type PhotoParams = z.infer<typeof photoParams>;

@ApiTags('photos')
@Controller('me/photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Get()
  @ApiContract({ summary: 'My photos, in order', access: 'signed-in', response: myPhotosSchema })
  async list(@CurrentAuth() auth: Auth) {
    return { items: await this.photos.list(auth.userId) };
  }

  @Post('uploads')
  @ApiContract({
    summary: 'Get a link to upload a photo to',
    access: 'signed-in',
    status: 201,
    body: photoUploadRequestSchema,
    response: photoUploadSchema,
  })
  upload(@CurrentAuth() auth: Auth, @Body() body: z.infer<typeof photoUploadRequestSchema>) {
    requireGoodStanding(auth);
    return this.photos.startUpload(auth.userId, body.contentType, body.bytes);
  }

  @Post(':id/complete')
  @ApiContract({
    summary: 'Say that the upload has finished',
    access: 'signed-in',
    status: 204,
    params: photoParams,
    response: null,
  })
  async complete(@CurrentAuth() auth: Auth, @Param() params: PhotoParams) {
    requireGoodStanding(auth);
    await this.photos.finishUpload(auth.userId, params.id);
  }

  @Put('order')
  @ApiContract({
    summary: 'Change the order. The first photo is the main one',
    access: 'signed-in',
    status: 204,
    body: photoOrderSchema,
    response: null,
  })
  async reorder(@CurrentAuth() auth: Auth, @Body() body: z.infer<typeof photoOrderSchema>) {
    requireGoodStanding(auth);
    await this.photos.reorder(auth.userId, body.ids);
  }

  @Delete(':id')
  @ApiContract({
    summary: 'Remove a photo and erase its files',
    access: 'signed-in',
    status: 204,
    params: photoParams,
    response: null,
  })
  async remove(@CurrentAuth() auth: Auth, @Param() params: PhotoParams) {
    await this.photos.remove(auth.userId, params.id);
  }
}

/** Removing a photo stays possible while suspended. */
function requireGoodStanding(auth: Auth): void {
  if (auth.status === 'suspended') {
    throw new AppError('FORBIDDEN', 'Your account is suspended, so your photos are locked');
  }
}
