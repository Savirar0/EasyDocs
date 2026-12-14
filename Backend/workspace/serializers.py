from rest_framework import serializers
from .models import Asset, BrowserTabs, Galaxy, Board

class AssetSerializer(serializers.ModelSerializer):
    class Meta:
        model=Asset
        fields = ['id', 'galaxy', 'title', 'file', 'x_position', 'y_position', 'width', 'height', 'uploaded_by']
        read_only_fields = ['uploaded_by']

class BrowserTabsSerializer(serializers.ModelSerializer):
    class Meta:
        model = BrowserTabs
        fields = [
            'id', 'board', 'galaxy', 'title', 'url', 'description',
            'preview_image', 'favicon_url', 'x_position', 'y_position',
            'width', 'height', 'default_width', 'default_height', 'created_by'
        ]
        read_only_fields = [
            'created_by', 'description', 'preview_image', 'favicon_url',
            'default_width', 'default_height',
        ]

    def validate(self, attrs):
        board = attrs.get('board', self.instance.board if self.instance else None)
        galaxy = attrs.get('galaxy', self.instance.galaxy if self.instance else None)
        request = self.context.get('request')

        if board and request and board.company_id != request.user.userprofile.company_id:
            raise serializers.ValidationError({
                'board': 'The selected board does not belong to your company.'
            })

        if galaxy and board and galaxy.board_id != board.id:
            raise serializers.ValidationError({
                'galaxy': 'The selected galaxy must belong to the selected board.'
            })

        return attrs

class GalaxySerializer(serializers.ModelSerializer):
    assets = AssetSerializer(many=True, read_only=True)
    class Meta:
        model=Galaxy
        fields = ['id', 'board', 'name', 'x_position', 'y_position', 'width', 'height', 'assets']

class BoardSerializer(serializers.ModelSerializer):
    galaxies = GalaxySerializer(many=True, read_only=True)
    class Meta:
        model = Board
        fields = ['id', 'company', 'board_type', 'name', 'galaxies']