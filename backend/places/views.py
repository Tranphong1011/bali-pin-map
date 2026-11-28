from django.conf import settings
from django.http import Http404, HttpResponse, JsonResponse
from rest_framework import status, viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import cinema, importing
from .models import Group, Pin, RefPlace
from .permissions import AppPasswordRequired, check_password
from .serializers import GroupSerializer, PinSerializer, RefPlaceListSerializer, RefPlaceSerializer

# Thresholds for "Reference" mode
MIN_REVIEWS = 1000  # strictly more than
MIN_RATING = 4.0


class GroupViewSet(viewsets.ModelViewSet):
    queryset = Group.objects.all()
    serializer_class = GroupSerializer
    pagination_class = None
    permission_classes = [AppPasswordRequired]


class PinViewSet(viewsets.ModelViewSet):
    """DELETE /api/pins/<id>/ unpins a place."""

    queryset = Pin.objects.all()
    serializer_class = PinSerializer
    pagination_class = None
    permission_classes = [AppPasswordRequired]


class RefPlaceViewSet(viewsets.ReadOnlyModelViewSet):
    pagination_class = None

    def get_queryset(self):
        qs = RefPlace.objects.filter(review_count__gt=MIN_REVIEWS, rating__gte=MIN_RATING)
        area = self.request.query_params.get('area')
        if area:
            qs = qs.filter(area=area)
        return qs

    def get_serializer_class(self):
        return RefPlaceListSerializer if self.action == 'list' else RefPlaceSerializer


@api_view(['GET'])
@permission_classes([AllowAny])
def cinema_schedule(request):
    """Movie showtimes in Bali cinemas (Cinema XXI), cached ~30 min."""
    try:
        return Response(cinema.get_schedule())
    except Exception as e:  # the cinema site is down or changed
        return Response({'detail': f'Could not load the cinema schedule ({e.__class__.__name__}).'},
                        status=status.HTTP_502_BAD_GATEWAY)


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def auth(request):
    """GET: is a password required? POST {password}: check it."""
    if request.method == 'GET':
        return Response({'required': bool(settings.APP_PASSWORD)})
    ok = check_password(str(request.data.get('password', '')))
    return Response({'ok': ok}, status=status.HTTP_200_OK if ok else status.HTTP_403_FORBIDDEN)


@api_view(['POST'])
def import_legacy(request):
    """Import a JSON file exported by the app (see places.importing)."""
    try:
        return Response(importing.import_legacy(request.data))
    except ValueError as e:
        return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# ---------- Android app (Trusted Web Activity) and PWA ----------

def assetlinks(request):
    """Digital Asset Links: proves the Android app and this site have the same owner (no URL bar in the app)."""
    return JsonResponse([{
        'relation': ['delegate_permission/common.handle_all_urls'],
        'target': {
            'namespace': 'android_app',
            'package_name': settings.ANDROID_PACKAGE,
            'sha256_cert_fingerprints': settings.ANDROID_CERT_SHA256,
        },
    }], safe=False)


def root_file(name, content_type):
    """Serves a file of the React build from the site root (a service worker only controls its own folder and below)."""
    def view(request):
        path = settings.FRONTEND_DIST / name
        if not path.exists():
            raise Http404(name)
        r = HttpResponse(path.read_bytes(), content_type=content_type)
        r['Cache-Control'] = 'no-cache'
        return r
    return view
