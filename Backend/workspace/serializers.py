from rest_framework import serializers
from .models import Asset, BrowserTabs, Galaxy, Board
from .access import accessible_boards

class AssetSerializer(serializers.ModelSerializer):
    class Meta:
        model=Asset
        fields = ['id', 'galaxy', 'title', 'file', 'x_position', 'y_position', 'width', 'height', 'uploaded_by']
        read_only_fields = ['uploaded_by']

    def validate_galaxy(self, galaxy):
        request = self.context.get('request')
        if request and not accessible_boards(request.user).filter(id=galaxy.board_id).exists():
            raise serializers.ValidationError('You do not have access to this board.')
        return galaxy

class BrowserTabsSerializer(serializers.ModelSerializer):
    class Meta:
        model = BrowserTabs
        fields = [
            'id', 'board', 'galaxy', 'title', 'url', 'x_position', 'y_position',
            'width', 'height', 'default_width', 'default_height', 'created_by'
        ]
        read_only_fields = [
            'created_by', 'default_width', 'default_height',
        ]

    def validate(self, attrs):
        board = attrs.get('board', self.instance.board if self.instance else None)
        galaxy = attrs.get('galaxy', self.instance.galaxy if self.instance else None)
        request = self.context.get('request')

        if board and request and not accessible_boards(request.user).filter(id=board.id).exists():
            raise serializers.ValidationError({
                'board': 'You do not have access to the selected board.'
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

    def validate_board(self, board):
        request = self.context.get('request')
        if request and not accessible_boards(request.user).filter(id=board.id).exists():
            raise serializers.ValidationError('You do not have access to this board.')
        return board

class BoardSerializer(serializers.ModelSerializer):
    galaxies = GalaxySerializer(many=True, read_only=True)
    class Meta:
        model = Board
        fields = ['id', 'owner', 'team', 'board_type', 'name', 'galaxies']
